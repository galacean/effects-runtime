import { getBanner, getPlugins } from '../../scripts/rollup-config-helper';

const pkg = require('./package.json');
const globals = {
  '@galacean/effects': 'ge',
  '@galacean/effects-plugin-gui': 'ge.gui',
  '@galacean/effects-plugin-ffd': 'ge.ffdPlugin',
  '@galacean/effects-plugin-multimedia': 'ge.multimediaPlugin',
  '@galacean/effects-plugin-rich-text': 'ge.richTextPlugin',
  '@galacean/effects-plugin-model': 'ge.modelPlugin',
};
const external = Object.keys(globals);
const banner = getBanner(pkg);
const plugins = getPlugins(pkg, { external });

export default () => {
  return [{
    input: 'src/index.ts',
    output: [{
      file: pkg.module,
      format: 'es',
      banner,
      sourcemap: true,
    }, {
      file: pkg.main,
      format: 'cjs',
      banner,
      sourcemap: true,
    }],
    external,
    plugins,
  }, {
    input: 'src/index.ts',
    output: {
      file: pkg.browser,
      format: 'umd',
      name: 'ge.editorGizmoPlugin',
      banner,
      globals,
      sourcemap: true,
    },
    external,
    plugins: getPlugins(pkg, { min: true, external }),
  }];
};
