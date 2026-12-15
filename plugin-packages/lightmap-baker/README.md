# @galacean/effects-plugin-lightmap-baker

在支持 WebGPU 的浏览器中烘焙 Effects 场景的静态漫反射光照。使用 HTTPS 或 localhost，在需要烘焙时加载插件。播放导出的场景只需要 Effects 和 model 插件。

```ts
import { bakeLighting } from '@galacean/effects-plugin-lightmap-baker';

const controller = new AbortController();
const bake = await bakeLighting(composition, {
  resolution: 2048,
  texelScale: 1,
  rays: 64,
  bounces: 3,
  signal: controller.signal,
  onProgress: ({ phase, progress }) => console.log(phase, progress),
});

const lighting = bake.apply();
```

传入已加载的 `Composition`。烘焙器直接读取当前场景的变换、顶点缓冲区、材质、灯光和环境纹理。烘焙完成后调用 `bake.apply()` 才会替换网格几何并绑定光照。可以直接丢弃未应用的结果。调用 `controller.abort()` 会终止正在构建 BVH 的 Worker，或在当前 GPU 批次完成后停止采样。撤销、替换结果或关闭场景时调用 `lighting.dispose()`，恢复原始几何体和光照并释放本次生成的资源。

再次烘焙时，可以传入 `sourceGeometries: lighting.originals`，在保留当前画面的同时使用原始网格和已有的 UV2 缓存。新结果就绪后，先调用 `lighting.dispose()`，再应用新结果。

连续预览时创建一个 `LightmapBaker`，重复调用 `baker.bake(composition, options)`，退出预览时调用 `baker.dispose()`。同一个实例按顺序执行任务，复用 WebGPU 设备、管线和尺寸匹配的缓冲区与纹理。单次调用 `bakeLighting` 会在烘焙结束后释放资源。

传入 `onPreview(bake)` 可接收过滤前的中间结果。回调中的 `status.done` 为 `false`，采样数和射线数表示优先区域的进度。图集布局、挂载节点和方向性设置相同时，`lighting.update(bake)` 会原地更新纹理并返回 `true`。等待 `baker.bake()` 返回即可取得完整结果。一次采样就能完成的任务会直接返回完整结果。

## DevTools 光照贴图密度

| 位置 | 参数 | 默认值 | 作用 |
| --- | --- | --- | --- |
| 模型导入 | `Lightmap Texel Size` | 0.2 | 展开 UV2 时每个纹素对应的世界单位数，越小越精细 |
| Lightmap Settings | `Texel Scale` | 1 | 调整整个场景的纹素密度，越大越精细 |
| Mesh 组件 | `Lightmap Texel Scale` | 1 | 只调整当前网格实例的纹素密度 |

烘焙时，网格在图集中的宽和高分别乘以全局倍率和组件倍率的乘积，再加上固定留白。例如全局倍率为 1.5、组件倍率为 2，网格的宽和高各为原来的 3 倍，纹素数约为原来的 9 倍。倍率不参与 UV2 的缓存键。

两个倍率随场景保存，切换 `Lighting Quality` 时保持不变。已有场景无需重新导入，没有导入尺寸的网格按 0.2 展开。重新导入模型后，新放置的实例使用新的导入尺寸，已放置的实例保留原有设置。

直接调用烘焙器时，从 `MeshComponent.lightmapTexelSize` 读取导入尺寸，从 `MeshComponent.lightmapTexelScale` 读取实例倍率。全局倍率由 `BakeOptions.texelScale` 指定。

展开 UV2 前，烘焙器按网格的世界缩放检查三角形。若最短边的长度平方小于 2⁻²³，或面积小到无法生成 UV 岛，烘焙器会在同一材质分组内寻找共享顶点位置的有效邻面。找到邻面时，该三角形沿用邻面的 UV2，不参与分岛和接缝求解。渲染和光线追踪仍保留原始三角形。没有可用邻面的独立部件照常参与展开。

## DevTools 烘焙质量

可以在 `Build → Lighting Quality` 或 `Build → Lightmap Settings… → Global Illumination` 中选择质量预设。预设只修改 `Global Illumination` 下的 `Rays per Texel` 和 `Irradiance Caching` 下的 `Cache Samples`。手动调整后的组合与所有档位都不匹配时显示 `Custom`。

| Lighting Quality | Rays per Texel | Cache Samples |
| --- | ---: | ---: |
| Preview | 32 | 4 |
| Medium（默认） | 128 | 16 |
| High | 512 | 32 |
| Production | 1024 | 64 |

切换档位会保留其他设置。`Global Illumination` 下的 `Bounces` 默认 4，设为 0 时禁用 `Irradiance Caching` 下的两项设置。`Cache Resolution` 默认 256，`Lightmap` 下的 `Max Atlas Size` 默认 2048。`Post-processing` 下的 `Denoise`、`Stitch Seams` 和 `Fill Gutters` 默认开启。

## DevTools 光照预览

在 `Build → Lightmap Settings… → Lightmap` 中，`Bicubic Filter` 默认开启。关闭后使用双线性过滤，可降低移动端的采样开销。此设置同时用于普通和方向性烘焙，切换质量预设时保持不变。更改后需要重新构建并应用光照。只点击 `Apply Settings` 时，已烘焙的贴图继续使用原来的过滤方式。

保存或导出场景时，`LightmapGIData.bicubicFilter` 记录本次烘焙实际使用的过滤方式。播放端优先读取该值，未记录该字段的场景沿用 model 插件的全局设置。

在 `Build → Lightmap Settings… → Lightmap` 中勾选 `Directional` 可启用方向性烘焙并显示 `Specular Intensity`。这个开关同时影响预览和正式构建，切换质量预设时保持不变。已应用的普通光照需要重新烘焙。

已有方向性光照时，拖动 `Specular Intensity` 可实时预览随视角变化的高光，无需重新烘焙。强度范围为 0 到 10，步长为 0.01，默认值 0 表示关闭。点击 `Apply Settings` 确认，保存或导出场景时会将强度写入 `LightmapGI.specularIntensity`。

在 `Build → Lighting Data` 中切换显示模式。

- `Baked` 默认显示场景已保存或手动应用的烘焙结果。
- `Preview` 自动预览使用 Preview 档的采样数，沿用当前图集上限、纹素密度、反弹次数、接缝和边缘填充设置。自动预览将缓存宽度限制在 128 像素以内，并关闭降噪。这两项限制只在自动预览时生效。暂停播放时，场景内容编辑、撤销或重做结束 500 毫秒后自动更新。预览期间可以继续编辑，新修改会取消正在计算的预览。工具栏显示预览状态，悬停可查看不可用的原因。

预览先为整张图集采样一次，再优先细化视口内未被遮挡的纹素，最后补齐其余区域并处理接缝和边缘。每次预览按采样开始时的相机计算一次可见范围。移动视口不会触发重烘焙，也不会改变本轮的优先顺序。

预览不会产生撤销记录，保存和导出只包含正式光照。执行 `Build Lighting Only` 会退出预览并使用 `Lighting Quality` 或自定义参数。点击 `Apply Now` 后再保存场景，即可保留这次构建的结果。

只调整灯光时，预览复用 UV、图集布局、BVH 和已上传的几何数据。平移或旋转网格时，如果世界空间的边长和夹角保持不变，预览保留 UV 和布局，重新计算世界坐标和 BVH。修改网格、子网格分组、缩放或纹素尺寸后，只对未命中缓存的网格重新展开。单独修改图集边长上限时可以复用 UV2。每次预览都会清空反弹缓存并重新计算整张图集的光照。

预览通过 `Geometry` 对象引用识别几何体。原地修改顶点或索引数据后，切回 `Baked` 再进入 `Preview`，即可重新读取网格数据。

## 场景约定

- 首次应用烘焙结果时在主合成根上创建 `LightmapGI`。存在一个启用的组件时复用它，网格路径以该组件为起点。一次烘焙输出一个多层贴图数组，不支持多个或预合成内部启用的 `LightmapGI`。
- 接收网格需要三角形、Float32 的 `POSITION` 和 `NORMAL`，以及可唯一定位的节点名称。设置 `StaticFlags.Lightmap` 的网格接收烘焙。未填写静态标记时默认接收。未勾选的网格仍可遮挡和发光。隐藏、蒙皮和形变网格会跳过。
- DevTools 导入模型时通过 Web Worker 使用 xatlas 生成局部 UV2。缓存键包含位置、法线、索引、材质分组、世界缩放和纹素尺寸。同一会话内最多保留 128 MiB 的展开结果。修改灯光或材质颜色可以复用结果。首次处理已有场景时按需生成。
- UV 岛使用 1 像素间距和 4 像素块对齐。跨岛顶点连同原属性一起拆分，生成 `TEXCOORD1`，原始顶点缓冲区保持不变。相同网格的各个实例可以共享局部 UV2，各自分配独立的贴图区域。
- 从能容纳最大网格及四周各 5 像素留白的正方形开始，交替增加宽和高，在 `Max Atlas Size` 以内试排。选择宽 × 高 × 页数最小的布局，像素数相同时保留较小的页。单个网格必须能放入一页。超出上限时，错误信息会指出网格和所需的尺寸。
- 方向光、点光和聚光灯遵循 `lightBakeMode`。未指定时与运行时一样采用 `Dynamic`，直射留到播放时计算，烘焙只记录间接光。选择 `Static` 会连同带阴影的直射一起烘焙。`Disabled` 和跟随相机的灯光不参与。
- 切换 Bake Mode 后，实时直射光按新模式计算，已有 Lightmap 保持绑定。需要重新烘焙才能更新贴图中的直射和间接光。
- Ambient 按线性颜色和强度累加，作为均匀环境光参与遮挡和反弹。使用 Lightmap 的网格从图集中读取这部分光照，其他网格仍实时计算 Ambient。修改 Ambient 后需要重新烘焙。
- 自发光三角形按面积、亮度和发光面数采样。天空盒使用内存中可读取的立方体贴图首级，支持 RGBD 与 sRGB。材质使用基础色、金属度和自发光系数，不读取材质纹理。

## 烘焙器 API 的采样与后处理

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `resolution` | 2048 | 每页图集的最大边长，16 至 4096 |
| `texelScale` | 1 | 全局纹素密度倍率 |
| `directional` | false | 烘焙一阶球谐系数，使表面法线贴图参与光照重建 |
| `bicubicFilter` | 沿用全局设置，默认 true | 开启时使用 4 × 4 双三次过滤，关闭时使用 2 × 2 双线性过滤，选择随烘焙结果保存 |
| `rays` | 512 | 每个纹素的目标射线数，1 至 1024 |
| `bounces` | 16 | 漫反射缓存迭代次数，0 至 64。设为 0 关闭缓存 |
| `cacheSize` | 256 | 每页反弹缓存的最大宽度，8 至 2048，高度保持图集比例 |
| `cacheSamples` | 32 | 迭代结束后的缓存累积样本数，1 至 256 |
| `denoise` | false | 普通模式使用四轮平面拟合，方向性模式使用联合非局部均值降噪 |
| `stitchSeams` | true | 按运行时的 Lightmap 过滤方式，对 UV 接缝两侧的采样值执行 64 轮阻尼 Jacobi 迭代 |
| `fillGutters` | true | 沿八个方向查找 4 个纹素以内的有效样本，填充 UV 岛边缘的空白纹素 |

Web Worker 按三角形中心分布最长轴的中点划分 BVH，所有页共享同一棵树。WebGPU 采样时，最近交点用于反弹，阴影射线找到遮挡后立即返回。反弹命中三角形时读取对应层的上一轮缓存，整轮完成后交换两套缓存。正式烘焙逐页复用累积、降噪和回读资源。渐进预览同时累积各页的可见区域。

间接光缓存和最终采样按最多 128 × 128 像素的区域划分工作量。烘焙器以编辑器 30 FPS 为目标，根据浏览器的实际帧间隔调整每帧的射线预算，并根据 GPU 完成一批工作的耗时调整每批区域数。同一帧内的多个批次共享预算。上一批完成后，有余量就继续提交，耗尽射线预算或达到帧时长上限时等到下一帧。每个样本最多投射 8 条射线。普通模式为完成整个样本，实际射线数可能略高于目标。

`onProgress` 依次报告 `preparing`、`building-bvh`、`indirect`、`baking` 和 `finished`。复用 BVH 或关闭反弹时会跳过相应阶段。`status.progress` 按间接光缓存和最终采样的预计射线工作量加权。`status.samples` 与 `status.bakedRays` 只统计最终采样，间接光阶段这两项为 0。

启用降噪会增加显存开销。普通模式下，设备支持 `float32-blendable` 时，以 32 位浮点精度累积，并在降噪时估计亮度方差。其他设备使用带权半浮点累积，降噪时按亮度估计噪声。

两种模式先拼接接缝，再填充 UV 岛边缘。只有同一网格内位置和法线均一致、UV 不同的边才参与拼接。默认开启 `bicubicFilter`，求解器使用与渲染一致的 4 × 4 双三次权重，并提高已覆盖纹素保留原始光照的权重。关闭后使用 2 × 2 双线性权重。切换过滤方式后需要重新烘焙才能更新接缝。

求解器只用有采样覆盖的纹素确定取值范围，空白纹素从这个范围的中点开始迭代。普通模式处理一层，方向性模式逐层处理四层系数，共用接缝约束和临时缓冲区。接缝处理的耗时和临时显存用量随过滤范围和接缝数量增加。

## 方向性烘焙

传入 `directional: true` 后，反弹缓存仍存储漫反射光照。最终采样在挂载节点的局部空间中记录方向，并同时写入四个半浮点渲染目标。静态直射光按表面法线与光源方向的夹角分配能量，矩形光的方向取自表面到矩形最近点的向量。间接光按每条射线的入射方向累积。

烘焙器先按颜色通道将 L1 编码为 `clamp(L1 / (8 × L0 + 0.000001) + 0.5, 0, 1)`，再依次降噪、拼接接缝和填充边缘。开启降噪时，四层共享由 `4 × L0`、漫反射颜色、法线和遮挡计算的权重。滤波以 256 × 256 像素为一块，每个像素在 21 × 21 搜索窗口内比较 7 × 7 邻域。

## 输出

`status.width`、`status.height` 和 `status.pages` 表示实际页宽、页高和页数。`bake.pixels` 按页连续存储 RGB16F 数据。`bake.getPage(i)` 返回第 i 页全部层的视图，`bake.layerCount` 表示所有页的总层数，`bake.getLayer(i)` 返回第 i 层的视图。

普通模式每页一层，以线性 RGB16F 保存漫反射光照（辐照度除以 π），与反弹缓存使用相同的约定。运行时采样后直接乘以接收表面的漫反射颜色。此前按辐照度存储的普通 Lightmap 需要重新烘焙。

方向性模式每页按 L0、L1.y、L1.z、L1.x 的顺序存储四层，运行时通过 `LightmapGIData.usesSphericalHarmonics` 启用方向性光照。以 2048 × 2048 的单页为例，四层共 96 MiB，普通模式为 24 MiB。

`bake.meshes` 保存对应网格和展开后的几何数据。DevTools 将应用记为一次可撤销的编辑。保存或导出时才把 UV2、`LightmapGIData`、`Texture2DArray` 和半浮点纹理写入场景，图集以 data URL 存入 `bins`。

UV2 展开使用 xatlas-wasm。采样、反弹缓存、光线追踪、普通模式降噪和接缝求解参考 three.js 的 `examples/webgpu_lightmap_baking.html` 和 three-mesh-bvh 0.9.18。方向性系数的投影、编码和降噪，以及两种模式共用的接缝识别和边缘填充，参考 Godot `1c4f1d9768` 的 `modules/lightmapper_rd`。移植来源及许可见 [NOTICE](./NOTICE)。

在仓库根目录执行 `pnpm --filter @galacean/effects-plugin-lightmap-baker... build` 可构建插件及工作区依赖。
