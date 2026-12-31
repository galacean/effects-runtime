/** 三维点坐标 */
export interface Point3D {
  x: number,
  y: number,
  z: number,
}

/** 可复用的张量积 Bézier 降阶求解器 */
export interface OrderReductionSolver {
  readonly sourceRowNum: number,
  readonly sourceColNum: number,
  readonly targetRowNum: number,
  readonly targetColNum: number,
  reduce: (sourceControlPoints: readonly Point3D[]) => Point3D[],
}

const BERNSTEIN_EPSILON = 1e-6;
const QR_ZERO_PIVOT = 1e-14;

/** 计算 Bernstein 基函数值 B(n, k, t)，与 vertex.glsl 中 bernstein() 逻辑一致 */
export function bernstein (n: number, k: number, t: number): number {
  t = Math.max(0, Math.min(1, t));
  if (k < 0 || k > n) { return 0; }
  if (Math.abs(t) < BERNSTEIN_EPSILON) { return k === 0 ? 1 : 0; }
  if (Math.abs(t - 1) < BERNSTEIN_EPSILON) { return k === n ? 1 : 0; }

  let coeff = 1;
  const limit = Math.min(k, n - k);

  for (let i = 0; i < limit; i++) {
    coeff = (coeff * (n - i)) / (i + 1);
  }

  return coeff * Math.pow(t, k) * Math.pow(1 - t, n - k);
}

/** 在参数空间 (u, v) 处计算 Bézier 张量积曲面输出位置 */
export function evaluateBezierSurface (
  u: number,
  v: number,
  rowNum: number,
  colNum: number,
  controlPoints: readonly Point3D[],
): Point3D {
  let rx = 0;
  let ry = 0;
  let rz = 0;

  for (let row = 0; row < rowNum; row++) {
    const bv = bernstein(rowNum - 1, row, v);

    for (let col = 0; col < colNum; col++) {
      const cp = controlPoints[row * colNum + col];

      if (!cp) { continue; }
      const weight = bernstein(colNum - 1, col, u) * bv;

      rx += cp.x * weight;
      ry += cp.y * weight;
      rz += cp.z * weight;
    }
  }

  return { x: rx, y: ry, z: rz };
}

/**
 * 创建可复用的张量积 Bézier 曲面最小二乘降阶求解器。
 * 利用规则采样网格的 Kronecker 可分离性（B = B_v ⊗ B_u），将二维最小二乘问题等价拆为两次 1D Householder QR 求解：
 * P = R_v · Q · R_uᵀ，避免构造条件数平方的正规方程 BᵀB，提高高阶（如 20→19）降阶的数值稳定性。
 */
export function createOrderReductionSolver (
  sourceRowNum: number,
  sourceColNum: number,
  targetRowNum: number,
  targetColNum: number,
  sampleMultiplier = 4,
): OrderReductionSolver {
  const multiplier = Number.isFinite(sampleMultiplier) ? Math.max(1, Math.floor(sampleMultiplier)) : 4;
  const sampleRows = Math.max(targetRowNum, targetRowNum * multiplier);
  const sampleCols = Math.max(targetColNum, targetColNum * multiplier);

  const reduceV = solveReductionMatrix1D(
    buildBernsteinMatrix1D(targetRowNum, sampleRows),
    buildBernsteinMatrix1D(sourceRowNum, sampleRows),
    targetRowNum,
    sourceRowNum,
  );
  const reduceU = solveReductionMatrix1D(
    buildBernsteinMatrix1D(targetColNum, sampleCols),
    buildBernsteinMatrix1D(sourceColNum, sampleCols),
    targetColNum,
    sourceColNum,
  );

  const reduce = (sourcePoints: readonly Point3D[]): Point3D[] => {
    const tempX = new Float64Array(targetRowNum * sourceColNum);
    const tempY = new Float64Array(targetRowNum * sourceColNum);
    const tempZ = new Float64Array(targetRowNum * sourceColNum);

    // 沿行方向（v）降阶：temp = R_v · Q
    for (let tr = 0; tr < targetRowNum; tr++) {
      const rvOff = tr * sourceRowNum;
      const tmpOff = tr * sourceColNum;

      for (let sr = 0; sr < sourceRowNum; sr++) {
        const w = reduceV[rvOff + sr];
        const srcOff = sr * sourceColNum;

        for (let sc = 0; sc < sourceColNum; sc++) {
          const cp = sourcePoints[srcOff + sc];

          if (!cp) { continue; }
          tempX[tmpOff + sc] += w * cp.x;
          tempY[tmpOff + sc] += w * cp.y;
          tempZ[tmpOff + sc] += w * cp.z;
        }
      }
    }

    // 沿列方向（u）降阶：P = temp · R_uᵀ
    const result: Point3D[] = new Array(targetRowNum * targetColNum);

    for (let tr = 0; tr < targetRowNum; tr++) {
      const tmpOff = tr * sourceColNum;
      const outOff = tr * targetColNum;

      for (let tc = 0; tc < targetColNum; tc++) {
        const ruOff = tc * sourceColNum;
        let x = 0;
        let y = 0;
        let z = 0;

        for (let sc = 0; sc < sourceColNum; sc++) {
          const w = reduceU[ruOff + sc];

          x += tempX[tmpOff + sc] * w;
          y += tempY[tmpOff + sc] * w;
          z += tempZ[tmpOff + sc] * w;
        }
        result[outOff + tc] = { x, y, z };
      }
    }

    return result;
  };

  return { sourceRowNum, sourceColNum, targetRowNum, targetColNum, reduce };
}

function buildBernsteinMatrix1D (pointCount: number, sampleCount: number): Float64Array {
  const matrix = new Float64Array(sampleCount * pointCount);
  const degree = pointCount - 1;

  for (let s = 0; s < sampleCount; s++) {
    const t = sampleCount === 1 ? 0.5 : s / (sampleCount - 1);
    const offset = s * pointCount;

    for (let k = 0; k < pointCount; k++) {
      matrix[offset + k] = bernstein(degree, k, t);
    }
  }

  return matrix;
}

/**
 * 使用 Householder QR 分解直接求解最小二乘问题 min ||targetBasis · X - sourceBasis||_F：
 * 直接对 targetBasis 做正交反射变换并同步作用于 sourceBasis，随后回代上三角矩阵 R，
 * 条件数保持在 κ(B) 而非正规方程的 κ(B)²。
 */
function solveReductionMatrix1D (
  targetBasis: Float64Array,
  sourceBasis: Float64Array,
  targetCount: number,
  sourceCount: number,
): Float64Array {
  const sampleCount = targetBasis.length / targetCount;
  const a = new Float64Array(targetBasis);
  const b = new Float64Array(sourceBasis);

  for (let k = 0; k < targetCount; k++) {
    let normSq = 0;

    for (let i = k; i < sampleCount; i++) {
      const val = a[i * targetCount + k];

      normSq += val * val;
    }

    const norm = Math.sqrt(normSq);

    if (norm <= QR_ZERO_PIVOT) {
      continue;
    }

    const akk = a[k * targetCount + k];
    const sign = akk >= 0 ? 1 : -1;
    const rkk = -sign * norm;
    const v0 = akk - rkk;
    const vNormSq = (normSq - akk * akk) + v0 * v0;

    if (vNormSq <= QR_ZERO_PIVOT) {
      continue;
    }
    const beta = 2 / vNormSq;

    // 将 Householder 反射 H = I - β·v·vᵀ 作用于 A 的剩余列
    for (let j = k + 1; j < targetCount; j++) {
      let dot = v0 * a[k * targetCount + j];

      for (let i = k + 1; i < sampleCount; i++) {
        dot += a[i * targetCount + k] * a[i * targetCount + j];
      }
      const scale = beta * dot;

      a[k * targetCount + j] -= scale * v0;
      for (let i = k + 1; i < sampleCount; i++) {
        a[i * targetCount + j] -= scale * a[i * targetCount + k];
      }
    }

    // 将同一 Householder 反射同步作用于右端矩阵 S（得到 Qᵀ·S）
    for (let c = 0; c < sourceCount; c++) {
      let dot = v0 * b[k * sourceCount + c];

      for (let i = k + 1; i < sampleCount; i++) {
        dot += a[i * targetCount + k] * b[i * sourceCount + c];
      }
      const scale = beta * dot;

      b[k * sourceCount + c] -= scale * v0;
      for (let i = k + 1; i < sampleCount; i++) {
        b[i * sourceCount + c] -= scale * a[i * targetCount + k];
      }
    }

    a[k * targetCount + k] = rkk;
  }

  // 上三角回代求解 R · X = (Qᵀ·S)[0..targetCount-1]
  const reduction = new Float64Array(targetCount * sourceCount);

  for (let c = 0; c < sourceCount; c++) {
    for (let i = targetCount - 1; i >= 0; i--) {
      let sum = b[i * sourceCount + c];

      for (let j = i + 1; j < targetCount; j++) {
        sum -= a[i * targetCount + j] * reduction[j * sourceCount + c];
      }
      const diag = a[i * targetCount + i];

      reduction[i * sourceCount + c] = Math.abs(diag) > QR_ZERO_PIVOT ? sum / diag : 0;
    }
  }

  return reduction;
}
