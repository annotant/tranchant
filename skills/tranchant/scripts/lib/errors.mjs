/**
 * The `code` of a Node.js system error (`ENOENT`, `EEXIST`…), if `error` has one.
 * @param {unknown} error
 * @returns {unknown}
 */
export const errorCode = (error) =>
  error instanceof Error && 'code' in error ? error.code : undefined

/** Why a read failed, in a few words. @param {unknown} error */
export const why = (error) => {
  const code = errorCode(error)
  if (typeof code === 'string') return code
  return error instanceof Error ? error.message : String(error)
}
