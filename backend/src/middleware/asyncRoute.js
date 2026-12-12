// Express 4 需要显式转交异步错误，包括模型返回后发生的保存冲突。
export function asyncRoute(handler) {
  return (req, res, next) => handler(req, res, next).catch(next);
}
