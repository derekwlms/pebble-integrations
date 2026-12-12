#!/usr/bin/env node
import { App } from 'aws-cdk-lib'
import { IndexRelayStack } from './stack.js'

const app = new App()

new IndexRelayStack(app, 'IndexRelay', {
  // The CDK CLI fills these in from your AWS credentials and config.
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
  description: 'Routes Pebble Index 01 ring recordings to integrations (Ask Claude, ...)',
})
