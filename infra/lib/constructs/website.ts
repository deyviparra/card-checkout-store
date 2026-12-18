import { Duration, RemovalPolicy, Stack } from 'aws-cdk-lib';
import { HttpApi } from 'aws-cdk-lib/aws-apigatewayv2';
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  Function as CloudFrontFunction,
  FunctionCode,
  FunctionEventType,
  FunctionRuntime,
  HeadersFrameOption,
  HeadersReferrerPolicy,
  OriginProtocolPolicy,
  OriginRequestPolicy,
  ResponseHeadersPolicy,
  ViewerProtocolPolicy,
} from 'aws-cdk-lib/aws-cloudfront';
import { HttpOrigin, S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { BlockPublicAccess, Bucket, BucketEncryption } from 'aws-cdk-lib/aws-s3';
import { BucketDeployment, Source } from 'aws-cdk-lib/aws-s3-deployment';
import { Construct } from 'constructs';

export interface WebsiteProps {
  /** Built SPA (frontend/dist). */
  readonly siteDirectory: string;
  /** API served under /api/* on the same domain. */
  readonly httpApi: HttpApi;
  /** Extra origins the browser may call (the payment gateway), for the CSP. */
  readonly connectSources: string[];
}

/**
 * One HTTPS domain (CloudFront) for everything:
 * - `/*` comes from a private S3 bucket (the React SPA),
 * - `/api/*` is forwarded to the HTTP API, without cache.
 * Same origin means no CORS, and one place to set security headers.
 */
export class Website extends Construct {
  readonly distribution: Distribution;

  constructor(scope: Construct, id: string, props: WebsiteProps) {
    super(scope, id);

    const bucket = new Bucket(this, 'Bucket', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const securityHeaders = this.createSecurityHeadersPolicy(
      'SecurityHeaders',
      'Security headers for the store (OWASP)',
      buildContentSecurityPolicy(props.connectSources),
    );
    // Swagger UI embeds inline <style> tags and React inline styles; allow them only on /api/docs*.
    const docsSecurityHeaders = this.createSecurityHeadersPolicy(
      'DocsSecurityHeaders',
      'Security headers for Swagger UI (allows inline styles only on /api/docs*)',
      buildContentSecurityPolicy(props.connectSources, { allowInlineStyles: true }),
    );

    // SPA routing: any path without a file extension is served by index.html,
    // so deep links like /cart work after a refresh. Only applies to the S3 behavior.
    const spaRouting = new CloudFrontFunction(this, 'SpaRouting', {
      runtime: FunctionRuntime.JS_2_0,
      code: FunctionCode.fromInline(`
function handler(event) {
  var request = event.request;
  if (!request.uri.includes('.')) {
    request.uri = '/index.html';
  }
  return request;
}`),
    });

    const apiDomain = `${props.httpApi.apiId}.execute-api.${Stack.of(this).region}.amazonaws.com`;

    const apiOrigin = new HttpOrigin(apiDomain, { protocolPolicy: OriginProtocolPolicy.HTTPS_ONLY });
    const apiBehavior = {
      origin: apiOrigin,
      // Redirecting a POST would lose its body, so plain HTTP is rejected instead.
      viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
      allowedMethods: AllowedMethods.ALLOW_ALL,
      cachePolicy: CachePolicy.CACHING_DISABLED,
      originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
    };

    this.distribution = new Distribution(this, 'Distribution', {
      comment: 'Card checkout store',
      defaultRootObject: 'index.html',
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        responseHeadersPolicy: securityHeaders,
        compress: true,
        functionAssociations: [
          { function: spaRouting, eventType: FunctionEventType.VIEWER_REQUEST },
        ],
      },
      additionalBehaviors: {
        'api/docs*': {
          ...apiBehavior,
          responseHeadersPolicy: docsSecurityHeaders,
        },
        'api/*': {
          ...apiBehavior,
          responseHeadersPolicy: securityHeaders,
        },
      },
    });

    new BucketDeployment(this, 'Deploy', {
      sources: [Source.asset(props.siteDirectory)],
      destinationBucket: bucket,
      distribution: this.distribution,
      distributionPaths: ['/*'],
    });
  }

  private createSecurityHeadersPolicy(
    id: string,
    comment: string,
    contentSecurityPolicy: string,
  ): ResponseHeadersPolicy {
    return new ResponseHeadersPolicy(this, id, {
      comment,
      securityHeadersBehavior: {
        strictTransportSecurity: {
          accessControlMaxAge: Duration.days(730),
          includeSubdomains: true,
          preload: true,
          override: true,
        },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        contentSecurityPolicy: {
          contentSecurityPolicy,
          override: true,
        },
      },
      customHeadersBehavior: {
        customHeaders: [
          {
            header: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
            override: true,
          },
        ],
      },
    });
  }
}

export interface ContentSecurityPolicyOptions {
  readonly allowInlineStyles?: boolean;
}

export function buildContentSecurityPolicy(
  connectSources: string[],
  options: ContentSecurityPolicyOptions = {},
): string {
  const styleSrc = options.allowInlineStyles ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'";
  return [
    "default-src 'self'",
    "script-src 'self'",
    styleSrc,
    "img-src 'self' data:",
    `connect-src ${['self', ...connectSources].map((s) => (s === 'self' ? "'self'" : s)).join(' ')}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
