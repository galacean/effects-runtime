import type { Engine } from '@galacean/effects';
import { spec, math, effectsClass, Component, SpriteComponent, Shader, generateGUID, logger } from '@galacean/effects';
import fs from './shader/fragment.glsl';
import vs from './shader/vertex.glsl';
import type { FFDComponentDataWithLayers, ReduceFFDOptions } from './reduction';
import {
  DEFAULT_MAX_BLOCK_NUM,
  MAX_BLOCK_NUM,
  MIN_BLOCK_NUM,
  MIN_VERTEX_UNIFORMS,
  createOrderReductionSolver,
  reduceFFDOrderForSceneData,
  resolveShaderConfig,
} from './reduction';

@effectsClass(spec.DataType.FFDComponent)
export class FFDComponent extends Component {
  private data: spec.FFDComponentData;

  private enableFFD = true;
  private rowNum = 5;
  private colNum = 5;

  private readonly controlPoints: math.Vector3[] = [];
  private readonly reducedLayers: math.Vector3[][] = [];
  private maxBlockNum = DEFAULT_MAX_BLOCK_NUM;
  private maxControlPoints = DEFAULT_MAX_BLOCK_NUM * DEFAULT_MAX_BLOCK_NUM;
  private layersDirty = false;
  private uniformsDirty = true;

  private currentSpriteComponent?: SpriteComponent;
  private originalShader?: Shader;
  private ffdShader?: Shader;
  private boundMin = new math.Vector3(-0.5, -0.5, 0.0);
  private boundMax = new math.Vector3(0.5, 0.5, 0.0);

  constructor (engine: Engine) {
    super(engine);

    const maxVertexUniforms = this.getMaxVertexUniforms();

    if (maxVertexUniforms < MIN_VERTEX_UNIFORMS) {
      this.enableFFD = false;
      logger.warn(`[FFDComponent] GPU maxVertexUniforms(${maxVertexUniforms}) < ${MIN_VERTEX_UNIFORMS}, FFD disabled for this component.`);
    }
  }

  override onStart (): void {
    this.collectSpriteComponents();
    this.uniformsDirty = true;
    this.syncShaderUniforms();
  }

  override onApplyAnimationProperties (): void {
    if (this.reducedLayers.length > 0) {
      this.layersDirty = true;
    }
    this.uniformsDirty = true;
  }

  override onUpdate (dt: number): void {
    if (this.enableFFD && this.uniformsDirty) {
      this.syncShaderUniforms();
    }
  }

  override onDestroy (): void {
    super.onDestroy();
    if (this.originalShader && this.currentSpriteComponent?.material) {
      const material = this.currentSpriteComponent.material;

      material.shader = this.originalShader;
      material.disableMacro?.('MAX_BLOCK_NUM');
      material.disableMacro?.('MAX_CONTROL_POINTS');
    }
    this.ffdShader?.dispose();
    this.ffdShader = undefined;
    this.originalShader = undefined;
    this.currentSpriteComponent = undefined;
  }

  /** 当前生效的 Shader 单边上限（MAX_BLOCK_NUM 宏值） */
  getMaxBlockNum (): number {
    return this.maxBlockNum;
  }

  /** 当前生效的 Shader 控制点数组上限（MAX_CONTROL_POINTS 宏值） */
  getMaxControlPoints (): number {
    return this.maxControlPoints;
  }

  /** 编辑器读取副本，避免绕过批量更新直接修改控制点。 */
  getLattice () {
    this.composeReducedLayersIfDirty();

    return {
      enabled: this.enableFFD && this.isValidLattice(this.controlPoints),
      rows: this.rowNum,
      columns: this.colNum,
      points: this.controlPoints.map(point => point.clone()),
      min: new math.Vector3().copyFrom(this.boundMin),
      max: new math.Vector3().copyFrom(this.boundMax),
    };
  }

  /**
   * 一次写入完整晶格；保留尺寸和索引顺序，并同步可序列化数据。
   * 行列须为 [2, 20] 内的整数，点集须完整且坐标有限；不合法时抛错且不修改点集。
   */
  setControlPoints (points: readonly math.Vector3[]): void {
    this.composeReducedLayersIfDirty();
    if (!this.data || points.length !== this.controlPoints.length || !this.isValidLattice(points)) {
      throw new Error('Invalid FFD control points.');
    }
    if (this.reducedLayers.length > 0) {
      // 按增量写入首层，保留其余动画层状态，使编辑器取消编辑回滚时无损恢复
      const baseLayer = this.reducedLayers[0];

      for (let i = 0; i < points.length; i++) {
        baseLayer[i].x += points[i].x - this.controlPoints[i].x;
        baseLayer[i].y += points[i].y - this.controlPoints[i].y;
        baseLayer[i].z += points[i].z - this.controlPoints[i].z;
      }
      this.layersDirty = false;
      (this.data as FFDComponentDataWithLayers).reducedLayers = this.reducedLayers.map(
        layer => layer.map(pt => pt.clone()),
      );
    }
    // 动画混合器会缓存数组和控制点引用，必须原地更新。
    points.forEach((point, i) => this.controlPoints[i].copyFrom(point));
    this.data.controlPoints = this.controlPoints.map(point => point.clone());
    this.uniformsDirty = true;
    this.syncShaderUniforms();
  }

  override fromData (data: spec.FFDComponentData): void {
    super.fromData(data);
    this.data = data;
    this.initData();
  }

  /**
   * 将当前静态高阶 FFD 控制点降阶到目标分辨率（仅用于 onStart 兜底）。
   */
  private reduceOrder (targetRowNum: number, targetColNum: number, sampleMultiplier = 4): void {
    this.composeReducedLayersIfDirty();
    if (!this.isValidLattice(this.controlPoints) || targetRowNum === this.rowNum && targetColNum === this.colNum) {
      return;
    }

    const solved = createOrderReductionSolver(this.rowNum, this.colNum, targetRowNum, targetColNum, sampleMultiplier)
      .reduce(this.controlPoints);

    this.rowNum = targetRowNum;
    this.colNum = targetColNum;
    solved.forEach((pt, i) => this.controlPoints[i].set(pt.x, pt.y, pt.z));
    this.controlPoints.length = solved.length;
    this.reducedLayers.length = 0;
    this.layersDirty = false;

    if (this.data) {
      this.data.rowNum = targetRowNum;
      this.data.colNum = targetColNum;
      this.data.controlPoints = this.controlPoints.map(point => point.clone());
      delete (this.data as FFDComponentDataWithLayers).reducedLayers;
    }
    this.uniformsDirty = true;
    this.syncShaderUniforms();
  }

  private getMaxVertexUniforms (): number {
    return this.engine.displayServer.renderingDevice.gpuCapability.detail.maxVertexUniforms;
  }

  private isValidDimensions (rowNum: number, colNum: number): boolean {
    return Number.isInteger(rowNum) && rowNum >= MIN_BLOCK_NUM && rowNum <= MAX_BLOCK_NUM
      && Number.isInteger(colNum) && colNum >= MIN_BLOCK_NUM && colNum <= MAX_BLOCK_NUM;
  }

  private isValidLattice (points: readonly math.Vector3[]): boolean {
    if (!this.isValidDimensions(this.rowNum, this.colNum) || points.length !== this.rowNum * this.colNum) {
      return false;
    }
    for (let i = 0; i < points.length; i++) {
      const p = points[i];

      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
        return false;
      }
    }

    return true;
  }

  private restoreOriginalShader (spriteComponent: SpriteComponent): void {
    if (this.originalShader && spriteComponent.material) {
      const material = spriteComponent.material;

      material.shader = this.originalShader;
      material.disableMacro?.('MAX_BLOCK_NUM');
      material.disableMacro?.('MAX_CONTROL_POINTS');
    }
  }

  private applyShaderConfig (spriteComponent: SpriteComponent): void {
    if (!this.enableFFD) {
      this.restoreOriginalShader(spriteComponent);

      return;
    }

    if (!this.isValidLattice(this.controlPoints)) {
      this.enableFFD = false;
      this.restoreOriginalShader(spriteComponent);
      logger.warn(`[FFDComponent] 无效的控制点晶格 (${this.rowNum}×${this.colNum})，FFD 已禁用并回退普通渲染`);

      return;
    }

    const maxVertexUniforms = this.getMaxVertexUniforms();
    const shaderConfig = resolveShaderConfig(this.rowNum, this.colNum, maxVertexUniforms);

    if (!shaderConfig) {
      this.enableFFD = false;
      this.restoreOriginalShader(spriteComponent);
      logger.warn(`[FFDComponent] 设备 maxVertexUniforms=${maxVertexUniforms}，无法容纳任何预设档位，FFD 已禁用`);

      return;
    }

    this.maxBlockNum = shaderConfig.maxBlockNum;
    this.maxControlPoints = shaderConfig.maxControlPoints;

    // 兜底静态降阶：对未经过 FFDLoader 预处理的静态高阶组件自动降阶；
    // 若已被 loader 因不支持的动态轨道跳过，则直接禁用 FFD 并保留完整控制点数组避免轨道越界。
    if (shaderConfig.targetRowNum < this.rowNum || shaderConfig.targetColNum < this.colNum) {
      if ((this.data as FFDComponentDataWithLayers | undefined)?.skipStaticReduction) {
        this.enableFFD = false;
        this.restoreOriginalShader(spriteComponent);
        logger.warn(
          `[FFDComponent] 设备 maxVertexUniforms=${maxVertexUniforms} 无法容纳 ${this.rowNum}×${this.colNum}，` +
          '且动态轨道未降阶，已禁用 FFD 并保留完整控制点数组',
        );

        return;
      }
      logger.warn(
        `[FFDComponent] 设备 maxVertexUniforms=${maxVertexUniforms}，无法容纳 ${this.rowNum}×${this.colNum}，` +
        `自动降阶至 ${shaderConfig.targetRowNum}×${shaderConfig.targetColNum} ` +
        `(MAX_BLOCK_NUM=${this.maxBlockNum}, MAX_CONTROL_POINTS=${this.maxControlPoints})`,
      );
      this.reduceOrder(shaderConfig.targetRowNum, shaderConfig.targetColNum);
    }

    if (!this.originalShader) {
      this.originalShader = spriteComponent.material.shader;
    }
    if (!this.ffdShader) {
      const shader = new Shader(this.engine);

      shader.fromData({ vertex: vs, fragment: fs, id: generateGUID(), dataType: spec.DataType.Shader });
      this.ffdShader = shader;
    }
    spriteComponent.material.shader = this.ffdShader;
    spriteComponent.material.enableMacro?.('MAX_BLOCK_NUM', this.maxBlockNum);
    spriteComponent.material.enableMacro?.('MAX_CONTROL_POINTS', this.maxControlPoints);
  }

  private collectSpriteComponents (): void {
    const currentComponent = this.item?.getComponent(SpriteComponent);

    if (!currentComponent) {
      return;
    }

    if (!this.currentSpriteComponent) {
      this.applyShaderConfig(currentComponent);
    }

    this.currentSpriteComponent = currentComponent;
  }

  private initData (): void {
    if (!this.data?.controlPoints) {
      return;
    }
    this.enableFFD = this.getMaxVertexUniforms() >= MIN_VERTEX_UNIFORMS;

    const { boundMax: bMax, boundMin: bMin, rowNum, colNum, controlPoints } = this.data;

    this.boundMax = new math.Vector3(bMax.x, bMax.y, bMax.z);
    this.boundMin = new math.Vector3(bMin.x, bMin.y, bMin.z);
    this.rowNum = rowNum;
    this.colNum = colNum;
    this.controlPoints.length = 0;
    this.reducedLayers.length = 0;
    this.layersDirty = false;

    if (!this.isValidDimensions(rowNum, colNum)) {
      this.enableFFD = false;
      if (this.currentSpriteComponent) {
        this.restoreOriginalShader(this.currentSpriteComponent);
      }
      logger.warn(`[FFDComponent] rowNum(${rowNum}) 或 colNum(${colNum}) 非法，FFD 已禁用`);

      return;
    }

    const capacity = rowNum * colNum;

    for (let i = 0; i < capacity; i++) {
      const pt = controlPoints[i];

      this.controlPoints.push(new math.Vector3(pt?.x ?? 0, pt?.y ?? 0, pt?.z ?? 0));
    }

    const rawLayers = (this.data as FFDComponentDataWithLayers).reducedLayers;

    if (Array.isArray(rawLayers) && rawLayers.length > 0 && rawLayers.every(l => Array.isArray(l) && l.length === capacity)) {
      for (const layer of rawLayers) {
        this.reducedLayers.push(layer.map(pt => new math.Vector3(pt?.x ?? 0, pt?.y ?? 0, pt?.z ?? 0)));
      }
      this.layersDirty = true;
      this.composeReducedLayersIfDirty();
    }

    if (this.currentSpriteComponent) {
      this.applyShaderConfig(this.currentSpriteComponent);
    }

    this.uniformsDirty = true;
    this.syncShaderUniforms();
  }

  private composeReducedLayersIfDirty (): void {
    if (!this.layersDirty || this.reducedLayers.length === 0) {
      return;
    }
    for (let i = 0; i < this.controlPoints.length; i++) {
      let x = 0;
      let y = 0;
      let z = 0;

      for (let l = 0; l < this.reducedLayers.length; l++) {
        const pt = this.reducedLayers[l][i];

        x += pt.x;
        y += pt.y;
        z += pt.z;
      }
      this.controlPoints[i].set(x, y, z);
    }
    this.layersDirty = false;
  }

  private syncShaderUniforms (): void {
    this.composeReducedLayersIfDirty();
    const material = this.enableFFD ? this.currentSpriteComponent?.material : undefined;

    if (!material) {
      return;
    }
    material.setVector3('_BoundMin', this.boundMin);
    material.setVector3('_BoundMax', this.boundMax);
    material.setInt('_RowNum', this.rowNum);
    material.setInt('_ColNum', this.colNum);
    material.setVector3Array('_ControlPoints', this.controlPoints);
    this.uniformsDirty = false;
  }

  /** 对场景中的所有 FFD 进行降阶处理（自动检测静态或动态 FFD） */
  static reduceSceneOrder (
    jsonScene: Record<string, unknown>,
    targetRowNum: number,
    targetColNum: number,
    options?: ReduceFFDOptions,
  ): boolean {
    return reduceFFDOrderForSceneData(jsonScene, targetRowNum, targetColNum, options);
  }
}
