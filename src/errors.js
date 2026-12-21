export class XhscliError extends Error {
  constructor(code, message, options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'XhscliError'
    this.code = code
    if (options.details !== undefined) this.details = options.details
  }
}

export function serializeError(error) {
  if (error instanceof XhscliError) {
    return {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
    }
  }
  return {
    code: 'INTERNAL_ERROR',
    message: error instanceof Error ? error.message : String(error),
  }
}

export function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}
