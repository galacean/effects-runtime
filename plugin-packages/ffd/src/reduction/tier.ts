/** 支持的最小/最大控制点网格维度 */
export const MIN_BLOCK_NUM = 2;
export const MAX_BLOCK_NUM = 20;

/** Shader 侧控制点数组每维默认上限，与 vertex.glsl 中 MAX_BLOCK_NUM 兜底值一致 */
export const DEFAULT_MAX_BLOCK_NUM = 13;

/** 非控制点 uniform 固定开销（mat4×3 + vec4×3 + vec3×3 + vec2×1 + int×2 ≈ 22 slots） */
export const FIXED_UNIFORM_OVERHEAD = 22;

/** 降级时的预设单边档位（从大到小排列），用于控制 Shader 变体数量 */
export const REDUCTION_TIERS: readonly number[] = [13, 9, 5];

/** 启用 FFD 的最低 Vertex Uniform 容量阈值（最低 5×5 需 47 slots，按 WebGL 档位取整留余量为 64） */
export const MIN_VERTEX_UNIFORMS = 64;

/** 最终解析出的 FFD 目标分辨率与 Shader 宏分档配置 */
export interface FFDShaderConfig {
  targetRowNum: number,
  targetColNum: number,
  maxBlockNum: number,
  maxControlPoints: number,
}

/**
 * 将控制点分辨率压缩到给定的单边上限与最大总点数内（保比例缩放 + 贪心回填，绝不升阶）。
 */
export function resolveTargetResolution (
  rowNum: number,
  colNum: number,
  maxBlockNum: number,
  maxControlPoints = maxBlockNum * maxBlockNum,
): { rowNum: number, colNum: number } {
  const clampedRow = Math.min(rowNum, maxBlockNum);
  const clampedCol = Math.min(colNum, maxBlockNum);

  if (clampedRow * clampedCol <= maxControlPoints) {
    return { rowNum: clampedRow, colNum: clampedCol };
  }

  const scale = Math.sqrt(maxControlPoints / (clampedRow * clampedCol));
  let targetRow = Math.max(MIN_BLOCK_NUM, Math.min(clampedRow, Math.floor(clampedRow * scale)));
  let targetCol = Math.max(MIN_BLOCK_NUM, Math.min(clampedCol, Math.floor(clampedCol * scale)));

  while (targetRow * targetCol > maxControlPoints && (targetRow > MIN_BLOCK_NUM || targetCol > MIN_BLOCK_NUM)) {
    if (targetRow >= targetCol && targetRow > MIN_BLOCK_NUM) { targetRow--; } else { targetCol--; }
  }

  while (targetRow < clampedRow || targetCol < clampedCol) {
    const canGrowRow = targetRow < clampedRow && (targetRow + 1) * targetCol <= maxControlPoints;
    const canGrowCol = targetCol < clampedCol && targetRow * (targetCol + 1) <= maxControlPoints;

    if (!canGrowRow && !canGrowCol) { break; }
    if (canGrowRow && (!canGrowCol || targetRow / clampedRow <= targetCol / clampedCol)) {
      targetRow++;
    } else {
      targetCol++;
    }
  }

  return { rowNum: targetRow, colNum: targetCol };
}

/**
 * 根据控制点行列数与设备 maxVertexUniforms 计算最优目标分辨率和 Shader 宏分档：
 * - Uniform 占用按 MAX_CONTROL_POINTS 计量，非方形网格无需为方形冗余付费；
 * - MAX_BLOCK_NUM 与 MAX_CONTROL_POINTS 向上归档至预设档位以收敛 Shader 变体数；
 * - 无法满足任何档位时返回 null。
 */
export function resolveShaderConfig (
  rowNum: number,
  colNum: number,
  maxVertexUniforms: number,
  reductionTiers: readonly number[] = REDUCTION_TIERS,
): FFDShaderConfig | null {
  if (
    !Number.isFinite(rowNum) || !Number.isFinite(colNum)
    || rowNum < MIN_BLOCK_NUM || colNum < MIN_BLOCK_NUM
    || !Number.isFinite(maxVertexUniforms) || maxVertexUniforms < MIN_VERTEX_UNIFORMS
  ) {
    return null;
  }

  const availableSlots = maxVertexUniforms - FIXED_UNIFORM_OVERHEAD;
  const blockTiers = Array.from(new Set([
    MAX_BLOCK_NUM,
    ...reductionTiers.filter(t => Number.isInteger(t) && t >= MIN_BLOCK_NUM && t <= MAX_BLOCK_NUM),
  ])).sort((a, b) => a - b);
  const supportedCapacities = blockTiers.map(t => t * t).filter(cap => cap <= availableSlots);

  if (supportedCapacities.length === 0) {
    return null;
  }

  const maxSupportedCapacity = supportedCapacities[supportedCapacities.length - 1];
  const target = resolveTargetResolution(
    Math.min(Math.floor(rowNum), MAX_BLOCK_NUM),
    Math.min(Math.floor(colNum), MAX_BLOCK_NUM),
    MAX_BLOCK_NUM,
    maxSupportedCapacity,
  );
  const maxBlockNum = blockTiers.find(t => t >= Math.max(target.rowNum, target.colNum)) ?? MAX_BLOCK_NUM;
  const maxControlPoints = supportedCapacities.find(c => c >= target.rowNum * target.colNum) ?? maxSupportedCapacity;

  return { targetRowNum: target.rowNum, targetColNum: target.colNum, maxBlockNum, maxControlPoints };
}

/** 根据控制点行列数和设备 maxVertexUniforms 计算最优 MAX_BLOCK_NUM 档位；无法支持返回 0。 */
export function getOptimalBlockNum (
  rowNum: number,
  colNum: number,
  maxVertexUniforms: number,
  reductionTiers: readonly number[] = REDUCTION_TIERS,
): number {
  return resolveShaderConfig(rowNum, colNum, maxVertexUniforms, reductionTiers)?.maxBlockNum ?? 0;
}
