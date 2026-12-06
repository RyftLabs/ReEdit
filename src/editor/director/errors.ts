/** A failure the Director UI can explain in plain language. */
export type DirectorErrorCode =
  | 'NO_KEY'
  | 'NO_MODEL'
  | 'BAD_URL'
  | 'NETWORK'
  | 'CORS'
  | 'AUTH'
  | 'RATE_LIMIT'
  | 'NOT_FOUND'
  | 'PROVIDER'
  | 'EMPTY'
  | 'BAD_JSON'
  | 'BAD_PLAN'
  | 'ABORTED'

export class DirectorError extends Error {
  code: DirectorErrorCode
  detail?: string
  status?: number

  constructor(code: DirectorErrorCode, message: string, detail?: string, status?: number) {
    super(message)
    this.name = 'DirectorError'
    this.code = code
    this.detail = detail
    this.status = status
  }
}
