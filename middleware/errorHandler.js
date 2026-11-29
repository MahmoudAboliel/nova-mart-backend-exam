import AppError from "../utils/AppError.js";

const errorHandler = (err, req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  const isOperational = err instanceof AppError;
  if (!isOperational) {
    console.error(err);
  }

  res.status(isOperational ? err.statusCode : 500).json({
    success: false,
    message: isOperational ? err.message : "Internal server error",
  });
};

export default errorHandler;
