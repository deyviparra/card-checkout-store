import { CfnOutput, Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { Api } from './constructs/api';
import { Website } from './constructs/website';

export interface StoreStackProps extends StackProps {
  readonly backendEntry: string;
  readonly backendLockFile: string;
  readonly siteDirectory: string;
  readonly connectSources: string[];
}

export class StoreStack extends Stack {
  constructor(scope: Construct, id: string, props: StoreStackProps) {
    super(scope, id, props);

    const api = new Api(this, 'Api', {
      entry: props.backendEntry,
      depsLockFilePath: props.backendLockFile,
      secretsPath: '/card-checkout-store/',
    });

    const website = new Website(this, 'Website', {
      siteDirectory: props.siteDirectory,
      httpApi: api.httpApi,
      connectSources: props.connectSources,
    });

    new CfnOutput(this, 'SiteUrl', {
      description: 'Public URL of the store (SPA and /api)',
      value: `https://${website.distribution.distributionDomainName}`,
    });
    new CfnOutput(this, 'ApiDirectUrl', {
      description: 'API Gateway URL (behind CloudFront in normal use)',
      value: api.httpApi.apiEndpoint,
    });
  }
}
