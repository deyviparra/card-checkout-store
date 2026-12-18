/**
 * Result type for Railway Oriented Programming (ROP).
 *
 * A step that can fail returns `Ok(value)` or `Err(error)` instead of throwing. Steps are chained with
 * `map` and `andThen`: they run on the success track, and the first `Err` switches to the error track,
 * so every later step is skipped and the error reaches the end of the chain untouched.
 */
export type Result<T, E> = Ok<T, E> | Err<T, E>;

/** Async steps (database, payment gateway) return a Promise of a Result, or an AsyncResult. */
type MaybeAsync<R> = R | PromiseLike<R>;

export class Ok<T, E> {
  readonly ok = true;

  constructor(readonly value: T) {}

  /** Transforms the value with a function that cannot fail. */
  map<U>(fn: (value: T) => U): Result<U, E> {
    return new Ok(fn(this.value));
  }

  /** Nothing to transform: there is no error. */
  mapErr<F>(_fn: (error: E) => F): Result<T, F> {
    return new Ok(this.value);
  }

  /** Runs the next step, which can fail. */
  andThen<U, F>(fn: (value: T) => Result<U, F>): Result<U, E | F> {
    return fn(this.value);
  }

  /** Nothing to recover from: keeps the value. */
  orElse<F>(_fn: (error: E) => Result<T, F>): Result<T, F> {
    return new Ok(this.value);
  }

  /** Runs the next step when it is asynchronous. */
  asyncAndThen<U, F>(
    fn: (value: T) => MaybeAsync<Result<U, F>>,
  ): AsyncResult<U, E | F> {
    return AsyncResult.fromResult<T, E>(this).andThen(fn);
  }

  /** Leaves the railway: one handler per track. */
  match<R>(handlers: { ok: (value: T) => R; err: (error: E) => R }): R {
    return handlers.ok(this.value);
  }
}

export class Err<T, E> {
  readonly ok = false;

  constructor(readonly error: E) {}

  map<U>(_fn: (value: T) => U): Result<U, E> {
    return new Err(this.error);
  }

  mapErr<F>(fn: (error: E) => F): Result<T, F> {
    return new Err(fn(this.error));
  }

  andThen<U, F>(_fn: (value: T) => Result<U, F>): Result<U, E | F> {
    return new Err(this.error);
  }

  /** Recovers from the error with another step, which can fail too. */
  orElse<F>(fn: (error: E) => Result<T, F>): Result<T, F> {
    return fn(this.error);
  }

  asyncAndThen<U, F>(
    _fn: (value: T) => MaybeAsync<Result<U, F>>,
  ): AsyncResult<U, E | F> {
    return AsyncResult.fromResult<U, E | F>(new Err(this.error));
  }

  match<R>(handlers: { ok: (value: T) => R; err: (error: E) => R }): R {
    return handlers.err(this.error);
  }
}

export function ok<T, E = never>(value: T): Result<T, E> {
  return new Ok(value);
}

export function err<E, T = never>(error: E): Result<T, E> {
  return new Err(error);
}

/**
 * The same railway for asynchronous steps. It wraps a `Promise<Result>` and can be awaited directly:
 * `const result = await asyncResult;`.
 */
export class AsyncResult<T, E> implements PromiseLike<Result<T, E>> {
  private constructor(private readonly promise: Promise<Result<T, E>>) {}

  static from<T, E>(promise: Promise<Result<T, E>>): AsyncResult<T, E> {
    return new AsyncResult(promise);
  }

  static fromResult<T, E>(result: Result<T, E>): AsyncResult<T, E> {
    return new AsyncResult(Promise.resolve(result));
  }

  map<U>(fn: (value: T) => U | PromiseLike<U>): AsyncResult<U, E> {
    return new AsyncResult(
      this.promise.then(async (result) =>
        result.ok ? ok<U, E>(await fn(result.value)) : err<E, U>(result.error),
      ),
    );
  }

  mapErr<F>(fn: (error: E) => F): AsyncResult<T, F> {
    return new AsyncResult(this.promise.then((result) => result.mapErr(fn)));
  }

  andThen<U, F>(
    fn: (value: T) => MaybeAsync<Result<U, F>>,
  ): AsyncResult<U, E | F> {
    return new AsyncResult(
      this.promise.then((result): MaybeAsync<Result<U, E | F>> =>
        result.ok ? fn(result.value) : err(result.error),
      ),
    );
  }

  orElse<F>(fn: (error: E) => MaybeAsync<Result<T, F>>): AsyncResult<T, F> {
    return new AsyncResult(
      this.promise.then((result): MaybeAsync<Result<T, F>> =>
        result.ok ? ok(result.value) : fn(result.error),
      ),
    );
  }

  // Being awaitable is the point of AsyncResult: `await chain` gives the final Result.
  // oxlint-disable-next-line unicorn/no-thenable
  then<A = Result<T, E>, B = never>(
    onFulfilled?: ((result: Result<T, E>) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): Promise<A | B> {
    return this.promise.then(onFulfilled, onRejected);
  }
}
