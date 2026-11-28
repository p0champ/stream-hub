// Lets the tests import the app's TypeScript as Vite does: `./services` finds `./services.ts`.
import { register } from 'node:module';

const hook = `
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (e) {
    if (e.code === 'ERR_MODULE_NOT_FOUND' && /^\\.\\.?\\//.test(specifier) && !/\\.[cm]?[jt]s$/.test(specifier))
      return next(specifier + '.ts', context);
    throw e;
  }
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`, import.meta.url);
