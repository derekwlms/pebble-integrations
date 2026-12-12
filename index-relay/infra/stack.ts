import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib'
import * as ddb from 'aws-cdk-lib/aws-dynamodb'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as logs from 'aws-cdk-lib/aws-logs'
import type { Construct } from 'constructs'

const here = fileURLToPath(new URL('.', import.meta.url))

/**
 * Secrets and ids live in SSM under this prefix, created out-of-band (see README); CDK only
 * grants read access and never sees the values.
 */
export const PARAM_PREFIX = '/index-relay'

export class IndexRelayStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props)

    // Remembers recent delivery ids so the app's retries can't start duplicate sessions.
    const deliveries = new ddb.TableV2(this, 'Deliveries', {
      partitionKey: { name: 'deliveryId', type: ddb.AttributeType.STRING },
      timeToLiveAttribute: 'expiresAt',
      removalPolicy: RemovalPolicy.DESTROY,
    })

    const logGroup = new logs.LogGroup(this, 'RelayLogs', {
      retention: logs.RetentionDays.TWO_WEEKS,
      removalPolicy: RemovalPolicy.DESTROY,
    })

    // Bundled ahead of time by `pnpm build` (build.mjs) rather than by CDK's bundler.
    const relay = new lambda.Function(this, 'Relay', {
      code: lambda.Code.fromAsset(join(here, '../dist')),
      handler: 'index.handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(20),
      logGroup,
      environment: {
        TABLE_NAME: deliveries.tableName,
        PARAM_PREFIX,
        NODE_OPTIONS: '--enable-source-maps',
      },
    })
    deliveries.grantReadWriteData(relay)
    // AWSLambdaBasicExecutionRole only covers /aws/lambda/*, which a custom log group is not.
    logGroup.grantWrite(relay)
    relay.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [
          this.formatArn({ service: 'ssm', resource: 'parameter', resourceName: `${PARAM_PREFIX.slice(1)}/*` }),
        ],
      }),
    )

    // Public HTTPS endpoint for the Index app. Callers are authenticated in the handler by the
    // bearer token configured on the gesture, so the URL itself needs no IAM auth.
    const url = relay.addFunctionUrl({ authType: lambda.FunctionUrlAuthType.NONE })

    new CfnOutput(this, 'WebhookUrl', { value: url.url })
    new CfnOutput(this, 'LogGroup', { value: logGroup.logGroupName })
  }
}
