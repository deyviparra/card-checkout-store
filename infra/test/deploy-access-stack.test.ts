import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { DeployAccessStack } from '../lib/deploy-access-stack';

function synth(): Template {
  const app = new App();
  const stack = new DeployAccessStack(app, 'TestDeployAccess', {
    env: { account: '111111111111', region: 'us-east-2' },
    githubSubjectPrefix: 'repo:owner@1/repo@2',
    githubEnvironment: 'production',
  });
  return Template.fromStack(stack);
}

describe('DeployAccessStack', () => {
  const template = synth();

  it('registers the GitHub OIDC provider for STS', () => {
    template.hasResourceProperties('AWS::IAM::OIDCProvider', {
      Url: 'https://token.actions.githubusercontent.com',
      ClientIdList: ['sts.amazonaws.com'],
    });
  });

  it('trusts only the given repository and environment', () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      AssumeRolePolicyDocument: {
        Statement: [
          Match.objectLike({
            Action: 'sts:AssumeRoleWithWebIdentity',
            Condition: {
              StringEquals: {
                'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                'token.actions.githubusercontent.com:sub': 'repo:owner@1/repo@2:environment:production',
              },
            },
          }),
        ],
      },
    });
  });

  it('can only assume the CDK bootstrap roles', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Sid: 'AssumeCdkBootstrapRoles',
            Effect: 'Allow',
            Action: ['sts:AssumeRole', 'sts:TagSession'],
            Resource: Match.anyValue(),
          },
        ],
      },
    });
    const policies = template.findResources('AWS::IAM::Policy');
    const resource = JSON.stringify(Object.values(policies)[0]);
    expect(resource).toContain(':role/cdk-hnb659fds-*-111111111111-us-east-2');
  });
});
