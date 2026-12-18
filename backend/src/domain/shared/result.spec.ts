import { jest } from '@jest/globals';
import { AsyncResult, err, ok, type Result } from './result.js';

type ParseError = { code: 'NOT_A_NUMBER' };
type RangeError = { code: 'NEGATIVE' };

const parse = (text: string): Result<number, ParseError> =>
  Number.isNaN(Number(text)) ? err({ code: 'NOT_A_NUMBER' }) : ok(Number(text));
const positive = (value: number): Result<number, RangeError> =>
  value < 0 ? err({ code: 'NEGATIVE' }) : ok(value);

describe('Result', () => {
  describe('success track', () => {
    it('map transforms the value', () => {
      expect(ok(2).map((value) => value * 10)).toEqual(ok(20));
    });

    it('andThen runs the next step', () => {
      expect(parse('5').andThen(positive)).toEqual(ok(5));
    });

    it('mapErr and orElse keep the value', () => {
      const result = ok<number, string>(1);
      expect(result.mapErr((error) => error.length)).toEqual(ok(1));
      expect(result.orElse(() => ok(99))).toEqual(ok(1));
    });

    it('match calls the ok handler', () => {
      expect(
        ok(3).match({ ok: (value) => `ok ${value}`, err: () => 'err' }),
      ).toBe('ok 3');
    });
  });

  describe('error track', () => {
    it('the first error skips every later step', () => {
      const laterStep = jest.fn(positive);
      const result = parse('abc')
        .andThen(laterStep)
        .map((value) => value + 1);

      expect(result).toEqual(err({ code: 'NOT_A_NUMBER' }));
      expect(laterStep).not.toHaveBeenCalled();
    });

    it('a later step can fail too', () => {
      expect(parse('-4').andThen(positive)).toEqual(err({ code: 'NEGATIVE' }));
    });

    it('mapErr transforms the error', () => {
      expect(err('boom').mapErr((error) => error.toUpperCase())).toEqual(
        err('BOOM'),
      );
    });

    it('orElse recovers', () => {
      expect(err<string, number>('missing').orElse(() => ok(0))).toEqual(ok(0));
    });

    it('match calls the err handler', () => {
      expect(
        err('x').match({ ok: () => 'ok', err: (error) => `err ${error}` }),
      ).toBe('err x');
    });
  });
});

describe('AsyncResult', () => {
  const findPrice = async (id: string): Promise<Result<number, 'NOT_FOUND'>> =>
    id === 'p1' ? ok(100) : err('NOT_FOUND');

  it('chains sync and async steps and can be awaited', async () => {
    const result = await ok<string, never>('p1')
      .asyncAndThen(findPrice)
      .map(async (price) => price * 2)
      .andThen((price) => positive(price));

    expect(result).toEqual(ok(200));
  });

  it('stops at the first async error', async () => {
    const laterStep = jest.fn(positive);
    const result = await AsyncResult.from(findPrice('nope'))
      .map((price) => price + 1)
      .andThen(laterStep);

    expect(result).toEqual(err('NOT_FOUND'));
    expect(laterStep).not.toHaveBeenCalled();
  });

  it('asyncAndThen on an error does not run the step', async () => {
    const step = jest.fn(findPrice);
    expect(await err<string, string>('bad input').asyncAndThen(step)).toEqual(
      err('bad input'),
    );
    expect(step).not.toHaveBeenCalled();
  });

  it('mapErr transforms the error', async () => {
    expect(
      await AsyncResult.fromResult(err('slow')).mapErr((error) => `${error}!`),
    ).toEqual(err('slow!'));
  });

  it('orElse recovers from an error and keeps a success', async () => {
    const recover = jest.fn(async () => ok(0));
    expect(
      await AsyncResult.fromResult(err<string, number>('NOT_FOUND')).orElse(
        recover,
      ),
    ).toEqual(ok(0));
    expect(
      await AsyncResult.fromResult(ok<number, string>(7)).orElse(recover),
    ).toEqual(ok(7));
    expect(recover).toHaveBeenCalledTimes(1);
  });

  it('passes a thrown exception (a bug, not a business error) to the rejection handler', async () => {
    const failing = AsyncResult.fromResult(ok(1)).map((): number => {
      throw new Error('unexpected');
    });
    await expect(failing).rejects.toThrow('unexpected');
  });
});
