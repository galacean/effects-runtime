# @galacean/effects-plugin-lightmap-baker

在支持 WebGPU 的浏览器中烘焙 Effects 场景的静态漫反射光照。使用 HTTPS 或 localhost，在需要烘焙时加载插件。播放导出的场景只需要 Effects 和 model 插件。

```ts
import { bakeLighting } from '@galacean/effects-plugin-lightmap-baker';

const controller = new AbortController();
const bake = await bakeLighting(composition, {
  resolution: 512,
  rays: 64,
  bounces: 3,
  signal: controller.signal,
  onProgress: ({ phase, progress }) => console.log(phase, progress),
});

const lighting = bake.apply();
```

传入已加载的 `Composition`。烘焙器直接读取当前场景的变换、顶点缓冲区、材质、灯光和环境纹理。烘焙完成后调用 `bake.apply()` 才会替换网格几何并绑定光照。可以直接丢弃未应用的结果，或用 `controller.abort()` 在采样批次之间取消。撤销、替换结果或关闭场景时调用 `lighting.dispose()`，恢复原始几何体和光照并释放本次生成的资源。

再次烘焙时，可以传入 `sourceGeometries: lighting.originals`，在保留当前画面的同时使用原始网格重新展开 UV。新结果就绪后，先调用 `lighting.dispose()`，再应用新结果。

连续预览时创建一个 `LightmapBaker`，重复调用 `baker.bake(composition, options)`，退出预览时调用 `baker.dispose()`。同一个实例按顺序执行任务，复用 WebGPU 设备、管线和尺寸匹配的缓冲区与纹理。单次调用 `bakeLighting` 会在烘焙结束后释放资源。

传入 `onPreview(bake)` 可接收过滤前的中间结果。回调中的 `status.done` 为 `false`，采样数和射线数表示优先区域的进度。图集布局、挂载节点和方向性设置相同时，`lighting.update(bake)` 会原地更新纹理并返回 `true`。等待 `baker.bake()` 返回即可取得完整结果。一次采样就能完成的任务会直接返回完整结果。

## DevTools 光照预览

在 `Build → Lightmap Settings…` 中勾选 `Directional` 可启用方向性烘焙。这个开关同时影响预览和正式构建，切换质量预设时保持不变。已应用的普通光照需要重新烘焙。

已有方向性光照时，拖动 `Specular Intensity` 可实时预览随视角变化的高光，无需重新烘焙。强度范围为 0 到 10，步长为 0.01，默认值 0 表示关闭。点击 `Apply Settings` 确认，保存或导出场景时会将强度写入 `LightmapGI.specularIntensity`。

在 `Build → Lighting Data` 中切换显示模式。

- `Baked` 默认显示场景已保存或手动应用的烘焙结果。
- `Preview` 使用 512 × 512 图集、每个纹素 32 条目标射线和 2 次反弹。暂停播放时，场景内容编辑、撤销或重做结束 500 毫秒后自动更新。预览期间可以继续编辑，新修改会取消正在计算的预览。工具栏显示预览状态，悬停可查看不可用的原因。

预览先为整张图集采样一次，再优先细化视口内未被遮挡的纹素，最后补齐其余区域并处理接缝和边缘。每次预览按采样开始时的相机计算一次可见范围。移动视口不会触发重烘焙，也不会改变本轮的优先顺序。

预览不会产生撤销记录，保存和导出只包含正式光照。执行 `Build Lighting Only` 会退出预览并使用 `Lighting Quality` 或自定义参数。点击 `Apply Now` 后再保存场景，即可保留这次构建的结果。

只调整灯光时，预览复用 UV、图集布局、BVH 和已上传的几何数据。平移或旋转网格时，如果世界空间的边长和夹角保持不变，预览保留 UV 和布局，重新计算世界坐标和 BVH。替换接收网格的 `Geometry`、调整子网格分组、缩放或图集分辨率时，预览会重新展开和打包。每次预览都会清空反弹缓存并重新计算整张图集的光照。

预览通过 `Geometry` 对象引用识别几何体。原地修改顶点或索引数据后，切回 `Baked` 再进入 `Preview`，即可重新读取网格数据。

## 场景约定

- 首次应用烘焙结果时在主合成根上创建 `LightmapGI`。存在一个启用的组件时复用它，网格路径以该组件为起点。一次生成一张图集，不支持多个或预合成内部启用的 `LightmapGI`。
- 接收网格需要三角形、Float32 的 `POSITION` 和 `NORMAL`，以及可唯一定位的节点名称。设置 `StaticFlags.Lightmap` 的网格接收烘焙。未填写静态标记时默认接收。未勾选的网格仍可遮挡和发光。隐藏、蒙皮和形变网格会跳过。
- 按世界空间面积分配图集。展开时按相邻面的法线和材质分组，投影并检查拉伸与重叠，按统一密度打包。每个 UV 岛留 3 像素间距，写入 Float32 前后都会校验。跨岛顶点连同原属性一起拆分，生成 `TEXCOORD1`。
- 每个接收网格独立展开 UV2。共用同一份原始几何体的多个实例各自取得图集区域，原始顶点缓冲区保持不变。
- 方向光、点光和聚光灯遵循 `lightBakeMode`。未指定时与运行时一样采用 `Dynamic`，直射留到播放时计算，烘焙只记录间接光。选择 `Static` 会连同带阴影的直射一起烘焙。`Disabled` 和跟随相机的灯光不参与。
- 切换 Bake Mode 后，实时直射光按新模式计算，已有 Lightmap 保持绑定。需要重新烘焙才能更新贴图中的直射和间接光。
- Ambient 按线性颜色和强度累加，作为均匀环境光参与遮挡和反弹。使用 Lightmap 的网格从图集中读取这部分光照，其他网格仍实时计算 Ambient。修改 Ambient 后需要重新烘焙。
- 自发光三角形按面积、亮度和发光面数采样。天空盒使用内存中可读取的立方体贴图首级，支持 RGBD 与 sRGB。材质使用基础色、金属度和自发光系数，不读取材质纹理。

## 采样与后处理

| 选项 | 默认值 | 说明 |
| --- | --- | --- |
| `resolution` | 1024 | 正方形图集边长，16 至 4096。尺寸不足以放下 UV 岛时需要提高分辨率 |
| `directional` | false | 烘焙一阶球谐系数，使表面法线贴图参与光照重建 |
| `rays` | 512 | 每个纹素的目标射线数，1 至 1024 |
| `bounces` | 16 | 漫反射缓存迭代次数，0 至 64。设为 0 关闭缓存 |
| `cacheSize` | 256 | 反弹缓存边长，8 至 2048 |
| `cacheSamples` | 32 | 迭代结束后的缓存累积样本数，1 至 256 |
| `denoise` | false | 普通模式使用四轮平面拟合，方向性模式使用联合非局部均值降噪 |
| `stitchSeams` | true | 普通模式对接缝执行 64 轮阻尼 Jacobi 迭代，方向性模式按接缝两侧的 UV 混合四层光照 |
| `fillGutters` | true | 普通模式使用覆盖率金字塔，方向性模式沿八个方向扩展最多 4 像素 |

烘焙使用原生 WebGPU。按三角形中心分布最长轴的中点划分 BVH，最近交点用于反弹，阴影射线找到遮挡后立即返回。每次缓存迭代使用上轮完整结果，最终图集在固定缓存上继续低差异采样。每帧会根据最近的帧耗时调整工作量，每个样本最多投射 8 条射线。`status.samples` 与 `status.bakedRays` 分别报告实际样本和射线数。普通模式为完成整个样本，实际射线数可能略高于目标。

启用降噪会增加显存开销。普通模式下，设备支持 `float32-blendable` 时，以 32 位浮点精度累积，并在降噪时估计亮度方差。其他设备使用带权半浮点累积，降噪时按亮度估计噪声。

## 方向性烘焙

传入 `directional: true` 后，反弹缓存仍存储漫反射光照。最终采样在挂载节点的局部空间中记录方向，并同时写入四个半浮点渲染目标。静态直射光按表面法线与光源方向的夹角分配能量，矩形光的方向取自表面到矩形最近点的向量。间接光按每条射线的入射方向累积。

烘焙器先按颜色通道将 L1 编码为 `clamp(L1 / (8 × L0 + 0.000001) + 0.5, 0, 1)`，再处理降噪、边缘扩展和接缝。开启降噪时，四层共享由 `4 × L0`、漫反射颜色、法线和遮挡计算的权重。滤波以 256 × 256 像素为一块，每个像素在 21 × 21 搜索窗口内比较 7 × 7 邻域。

## 输出

`bake.pixels` 按层连续存储 RGB16F 数据，`bake.layerCount` 返回层数，`bake.getLayer(i)` 返回该层的视图。方向性模式依次存储 L0、L1.y、L1.z、L1.x，复用 `LightmapGIData.usesSphericalHarmonics` 和现有着色器。相同分辨率下，贴图的原始数据量是普通模式的 4 倍。以 2048 × 2048 为例，四层共 96 MiB，单层为 24 MiB。

普通模式的 `bake.pixels` 以线性 RGB16F 保存漫反射光照（辐照度除以 π），与反弹缓存使用相同的约定。运行时采样后直接乘以接收表面的漫反射颜色。此前按辐照度存储的普通 Lightmap 需要重新烘焙。

`bake.meshes` 保存对应网格和展开后的几何数据。DevTools 将应用记为一次可撤销的编辑。保存或导出时才把 UV2、`LightmapGIData`、`Texture2DArray` 和半浮点纹理写入场景，图集以 data URL 存入 `bins`。

UV 展开、反弹缓存和光线追踪参考 three.js 的 `examples/webgpu_lightmap_baking.html` 和 three-mesh-bvh 0.9.18。方向性系数、编码和过滤参考 Godot `1c4f1d9768` 的 `modules/lightmapper_rd`。移植来源及许可见 [NOTICE](./NOTICE)。

在仓库根目录执行 `pnpm --filter @galacean/effects-plugin-lightmap-baker... build` 可构建插件及工作区依赖。
