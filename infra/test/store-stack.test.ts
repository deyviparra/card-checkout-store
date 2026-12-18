import { join } from 'node:path';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { buildContentSecurityPolicy } from '../lib/constructs/website';
import { StoreStack } from '../lib/store-stack';

const fixtures = join(__dirname, 'fixtures');

function synth(): Template {
  // Template tests check the infrastructure, not the Lambda bundle: skip esbuild and npm.
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } });
  const stack = new StoreStack(app, 'TestStore', {
    env: { account: '111111111111', region: 'us-east-1' },
    backendEntry: join(fixtures, 'backend', 'lambda.js'),
    backendLockFile: join(fixtures, 'backend', 'package-lock.json'),
    siteDirectory: join(fixtures, 'site'),
    connectSources: ['https://payments.example.com'],
  });
  return Template.fromStack(stack);
}

describe('StoreStack', () => {
  const template = synth();

  it('runs the API on Node.js 24 (arm64) Lambda', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs24.x',
      Architectures: ['arm64'],
    });
  });

  it('lets the API read only its own secrets from SSM Parameter Store', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Environment: { Variables: Match.objectLike({ SSM_PARAMETER_PATH: '/card-checkout-store/' }) },
    });
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'ssm:GetParametersByPath',
            Resource: {
              'Fn::Join': ['', Match.arrayWith([Match.stringLikeRegexp(':parameter/card-checkout-store/$')])],
            },
          }),
        ]),
      },
    });
  });

  it('keeps the website bucket private and TLS-only', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
    template.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Deny',
            Condition: { Bool: { 'aws:SecureTransport': 'false' } },
          }),
        ]),
      },
    });
  });

  it('routes /api/docs* and /api/* to the HTTP API without caching', () => {
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        CacheBehaviors: [
          Match.objectLike({
            PathPattern: 'api/docs*',
            ViewerProtocolPolicy: 'https-only',
            CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad', // Managed-CachingDisabled
          }),
          Match.objectLike({
            PathPattern: 'api/*',
            ViewerProtocolPolicy: 'https-only',
            CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad', // Managed-CachingDisabled
          }),
        ],
        DefaultCacheBehavior: Match.objectLike({ ViewerProtocolPolicy: 'redirect-to-https' }),
      }),
    });
  });

  it('sends strict security headers for the store and allows inline styles only on Swagger UI', () => {
    template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: Match.objectLike({
        Comment: 'Security headers for the store (OWASP)',
        SecurityHeadersConfig: Match.objectLike({
          StrictTransportSecurity: Match.objectLike({ AccessControlMaxAgeSec: 63072000 }),
          FrameOptions: Match.objectLike({ FrameOption: 'DENY' }),
          ContentSecurityPolicy: Match.objectLike({
            ContentSecurityPolicy: Match.stringLikeRegexp("style-src 'self';.*connect-src 'self' https://payments\\.example\\.com"),
          }),
        }),
      }),
    });
    template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
      ResponseHeadersPolicyConfig: Match.objectLike({
        Comment: 'Security headers for Swagger UI (allows inline styles only on /api/docs*)',
        SecurityHeadersConfig: Match.objectLike({
          ContentSecurityPolicy: Match.objectLike({
            ContentSecurityPolicy: Match.stringLikeRegexp("script-src 'self'; style-src 'self' 'unsafe-inline';"),
          }),
        }),
      }),
    });
  });

  it('throttles the API stage', () => {
    template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      StageName: '$default',
      DefaultRouteSettings: { ThrottlingRateLimit: 20, ThrottlingBurstLimit: 40 },
    });
  });
});

describe('buildContentSecurityPolicy', () => {
  it('only allows the own origin when there are no extra sources', () => {
    expect(buildContentSecurityPolicy([])).toContain("connect-src 'self';");
    expect(buildContentSecurityPolicy([])).toContain("style-src 'self';");
  });

  it('allows inline styles only when explicitly requested (Swagger UI)', () => {
    const csp = buildContentSecurityPolicy([], { allowInlineStyles: true });
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("style-src 'self' 'unsafe-inline';");
  });
});
