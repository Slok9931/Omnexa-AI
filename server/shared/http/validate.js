/**
 * Validates request parts with zod schemas. Parsed (and defaulted) values are
 * exposed as `req.valid.{params,query,body}`; thrown ZodErrors reach the
 * central error handler as 400s.
 */
export const validate = (schemas) => (req, _res, next) => {
  const valid = {};
  for (const part of ['params', 'query', 'body']) {
    if (schemas[part]) valid[part] = schemas[part].parse(req[part] ?? {});
  }
  req.valid = valid;
  next();
};
