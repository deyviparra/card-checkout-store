import { CfnOutput, Duration, Stack, StackProps } from 'aws-cdk-lib';
import { OidcProviderNative, OpenIdConnectPrincipal, PolicyStatement, Role } from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

const GITHUB_OIDC_URL = 'https://token.actions.githubusercontent.com';
const GITHUB_OIDC_HOST = 'token.actions.githubusercontent.com';

export interface DeployAccessStackProps extends StackProps {
  /** GitHub repository allowed to deploy, as owner/name. */
  readonly githubRepository: string;
  /** GitHub environment the deploy job runs in. Its branch rules decide which branches can deploy. */
  readonly githubEnvironment: string;
  /** Qualifier of the CDK bootstrap roles (default hnb659fds). */
  readonly bootstrapQualifier?: string;
}

/**
 * Lets GitHub Actions deploy with short-lived credentials (OpenID Connect) instead of stored access keys.
 *
 * The role can only be assumed by one repository and one environment, and its only permission is to
 * assume the roles created by `cdk bootstrap`, which `cdk deploy` uses.
 */
export class DeployAccessStack extends Stack {
  readonly role: Role;

  constructor(scope: Construct, id: string, props: DeployAccessStackProps) {
    super(scope, id, props);

    const provider = new OidcProviderNative(this, 'GitHubOidcProvider', {
      url: GITHUB_OIDC_URL,
      clientIds: ['sts.amazonaws.com'],
    });

    this.role = new Role(this, 'GitHubDeployRole', {
      description: `Assumed by GitHub Actions in ${props.githubRepository} (${props.githubEnvironment}) to run cdk deploy`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new OpenIdConnectPrincipal(provider, {
        StringEquals: {
          [`${GITHUB_OIDC_HOST}:aud`]: 'sts.amazonaws.com',
          [`${GITHUB_OIDC_HOST}:sub`]: `repo:${props.githubRepository}:environment:${props.githubEnvironment}`,
        },
      }),
    });

    const qualifier = props.bootstrapQualifier ?? 'hnb659fds';
    this.role.addToPolicy(
      new PolicyStatement({
        sid: 'AssumeCdkBootstrapRoles',
        actions: ['sts:AssumeRole', 'sts:TagSession'],
        resources: [`arn:${this.partition}:iam::${this.account}:role/cdk-${qualifier}-*-${this.account}-${this.region}`],
      }),
    );

    new CfnOutput(this, 'DeployRoleArn', {
      description: 'Role for aws-actions/configure-aws-credentials (GitHub variable AWS_DEPLOY_ROLE_ARN)',
      value: this.role.roleArn,
    });
  }
}
