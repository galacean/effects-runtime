# Galacean Effects Lightmap Baker

为静态网格烘焙光照贴图。烘焙时，请在支持 WebGPU 的浏览器中通过 HTTPS 或 localhost 访问项目。播放已烘焙的场景只需 Effects 和 model 插件。

## 安装

烘焙器是私有工作区包。以下示例使用 pnpm 和 Vite，假设你的项目与 `effects-runtime` 目录同级。

在 `effects-runtime` 根目录构建烘焙器及其依赖。

```sh
pnpm install
pnpm --filter @galacean/effects-plugin-lightmap-baker clean
pnpm --filter @galacean/effects-plugin-lightmap-baker... build
```

在你的项目根目录链接同一份源码构建的三个包。

```sh
pnpm add \
  @galacean/effects@link:../effects-runtime/packages/effects \
  @galacean/effects-plugin-model@link:../effects-runtime/plugin-packages/model \
  @galacean/effects-plugin-lightmap-baker@link:../effects-runtime/plugin-packages/lightmap-baker
```

烘焙器从站点根路径 `/assets/` 加载 Worker。每次构建烘焙器后，将 Worker 文件复制到项目的静态资源目录。

```sh
mkdir -p public/assets
cp node_modules/@galacean/effects-plugin-lightmap-baker/dist/assets/*.js public/assets/
```

## 烘焙并播放

以下示例用已有的 `Player` 加载场景并烘焙首帧。首帧至少要有一个可见的静态三角网格，启用 `StaticFlags.Lightmap`（默认开启）并提供 Float32 格式的 `POSITION` 和 `NORMAL`。烘焙器会自动生成 UV2。

```ts
import type { Player } from '@galacean/effects';
import '@galacean/effects-plugin-model';

export async function loadAndBake (player: Player, url: string) {
  const composition = await player.loadScene(url, { autoplay: false });

  composition.setTime(0);

  const { bakeLighting } = await import('@galacean/effects-plugin-lightmap-baker');
  const bake = await bakeLighting(composition, { rays: 128, bounces: 4 });
  const lighting = bake.apply();

  composition.play();

  return lighting;
}
```

`bake.apply()` 只修改当前场景实例。保留 `loadAndBake` 返回的 `lighting`，卸载场景前调用 `lighting.dispose()`，恢复原始网格和光照并释放资源。烘焙参数见 [BakeOptions](./src/index.ts)。
