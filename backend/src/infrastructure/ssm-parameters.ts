import {
  GetParametersByPathCommand,
  type SSMClient,
} from '@aws-sdk/client-ssm';

/**
 * Reads every parameter under a path of SSM Parameter Store (D-022), decrypting SecureStrings, and
 * returns them by their last name segment: `/card-checkout-store/DATABASE_URL` → `DATABASE_URL`.
 *
 * Secrets therefore never appear in the CloudFormation template nor in the Lambda configuration;
 * the function reads them once per cold start with its own IAM permission.
 */
export async function readSsmParameters(
  client: Pick<SSMClient, 'send'>,
  path: string,
): Promise<Record<string, string>> {
  const values: Record<string, string> = {};
  let nextToken: string | undefined;
  do {
    const page = await client.send(
      new GetParametersByPathCommand({
        Path: path,
        WithDecryption: true,
        NextToken: nextToken,
      }),
    );
    for (const parameter of page.Parameters ?? []) {
      if (parameter.Name && parameter.Value !== undefined) {
        values[parameter.Name.slice(parameter.Name.lastIndexOf('/') + 1)] =
          parameter.Value;
      }
    }
    nextToken = page.NextToken;
  } while (nextToken);
  return values;
}
