import {
  ConditionalCheckFailedException,
  DeleteItemCommand,
  DynamoDBClient,
  PutItemCommand,
} from '@aws-sdk/client-dynamodb'
import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2'
import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'

const ssm = new SSMClient({})
const ddb = new DynamoDBClient({})
const ses = new SESv2Client({})

/** Rotated values are picked up within this long, without a redeploy. */
const SECRET_TTL_MS = 5 * 60_000
const cache = new Map<string, { value: Promise<string>; at: number }>()

/** Reads an SSM parameter (SecureString or String), cached across warm invocations. */
export function parameter(name: string): Promise<string> {
  const hit = cache.get(name)
  if (hit && Date.now() - hit.at < SECRET_TTL_MS) return hit.value

  const value = ssm.send(new GetParameterCommand({ Name: name, WithDecryption: true })).then((res) => {
    const v = res.Parameter?.Value?.trim()
    if (!v) throw new Error(`SSM parameter ${name} is empty`)
    return v
  })
  value.catch(() => cache.delete(name))
  cache.set(name, { value, at: Date.now() })
  return value
}

/** Long enough to cover the app's 10 automatic retries and a later manual Retry. */
const DELIVERY_TTL_S = 7 * 24 * 60 * 60

export async function claimDelivery(table: string, deliveryId: string): Promise<boolean> {
  try {
    await ddb.send(
      new PutItemCommand({
        TableName: table,
        Item: {
          deliveryId: { S: deliveryId },
          expiresAt: { N: String(Math.floor(Date.now() / 1000) + DELIVERY_TTL_S) },
        },
        ConditionExpression: 'attribute_not_exists(deliveryId)',
      }),
    )
    return true
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException) return false
    throw err
  }
}

export async function releaseDelivery(table: string, deliveryId: string): Promise<void> {
  await ddb.send(new DeleteItemCommand({ TableName: table, Key: { deliveryId: { S: deliveryId } } }))
}

export async function sendEmail(message: {
  from: string
  to: string
  subject: string
  text: string
  html: string
}): Promise<string> {
  const utf8 = (data: string) => ({ Data: data, Charset: 'UTF-8' })
  const res = await ses.send(
    new SendEmailCommand({
      FromEmailAddress: message.from,
      Destination: { ToAddresses: [message.to] },
      Content: {
        Simple: {
          Subject: utf8(message.subject),
          Body: { Text: utf8(message.text), Html: utf8(message.html) },
        },
      },
    }),
  )
  return res.MessageId ?? ''
}
