export function errorHandler(err, req, res, _next) {
  if (err?.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid resource identifier.' });
  }
  if (err?.name === 'ValidationError') {
    const message = Object.values(err.errors || {})
      .map((e) => e.message)
      .join(', ');
    return res.status(400).json({ error: message || 'Validation failed.' });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ error: 'A record with that unique value already exists.' });
  }

  const status = err?.status || 500;
  if (status >= 500) {
    console.error('[server error]', err);
  }
  res.status(status).json({
    error: status >= 500 ? 'Internal server error.' : err.message || 'Request failed.'
  });
}
