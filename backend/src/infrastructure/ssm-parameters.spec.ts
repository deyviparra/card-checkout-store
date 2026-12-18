import { describe, expect, it, jest } from '@jest/globals';
import { GetParametersByPathCommand } from '@aws-sdk/client-ssm';
import { readSsmParameters } from './ssm-parameters.js';

describe('readSsmParameters', () => {
  it('reads every page, decrypting, and keys values by their last name segment', async () => {
    const send = jest
      .fn<(command: GetParametersByPathCommand) => Promise<unknown>>()
      .mockResolvedValueOnce({
        Parameters: [{ Name: '/store/DATABASE_URL', Value: 'postgresql://db' }],
        NextToken: 'page-2',
      })
      .mockResolvedValueOnce({
        Parameters: [
          { Name: '/store/ADMIN_API_KEY', Value: 'admin' },
          { Name: '/store/EMPTY' },
        ],
      });

    const values = await readSsmParameters({ send } as never, '/store/');

    expect(values).toEqual({
      DATABASE_URL: 'postgresql://db',
      ADMIN_API_KEY: 'admin',
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0].input).toEqual({
      Path: '/store/',
      WithDecryption: true,
      NextToken: undefined,
    });
    expect(send.mock.calls[1][0].input.NextToken).toBe('page-2');
  });
});
