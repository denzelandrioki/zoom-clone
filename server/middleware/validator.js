const { ZodError } = require('zod');

const formatIssues = (issues) =>
  issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message
  }));

const validateRequest = ({ body, params, query }) => (req, res, next) => {
  try {
    if (body) {
      req.body = body.parse(req.body);
    }
    if (params) {
      req.params = params.parse(req.params);
    }
    if (query) {
      req.query = query.parse(req.query);
    }
    return next();
  } catch (error) {
    if (error instanceof ZodError) {
      return res.status(400).json({
        error: 'Validation error',
        details: formatIssues(error.issues)
      });
    }
    return next(error);
  }
};

module.exports = {
  validateRequest
};


