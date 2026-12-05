import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const stateDirectory = resolve(process.env.TEAM_DATA_DIR ?? fileURLToPath(new URL('../.data', import.meta.url)));
export const nativeRoot = state => join(state, 'native-penguin');
export const localCli = fileURLToPath(new URL('../../source/packages/cli/dist/penguin.js', import.meta.url));
