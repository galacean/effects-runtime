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
const CHOLESKY_REGULARIZATION = 1e-12;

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
 * 利用规则采样网格的 Kronecker 可分离性（B = B_v ⊗ B_u），将二维正规方程等价拆为两次 1D Cholesky 求解：
 * P = R_v · Q · R_uᵀ，其中 R_v = (B_vᵀ B_v)⁻¹(B_vᵀ S_v)、R_u = (B_uᵀ B_u)⁻¹(B_uᵀ S_u)。
 */
export function createOrderReductionSolver (
  sourceRowNum: number,
  sourceColNum: number,
  targetRowNum: number,
  targetColNum: number,
  sampleMultiplier = 4,
): OrderReductionSolver {
  const multiplier = Math.max(1, Math.floor(sampleMultiplier));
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

function solveReductionMatrix1D (
  targetBasis: Float64Array,
  sourceBasis: Float64Array,
  targetCount: number,
  sourceCount: number,
): Float64Array {
  const sampleCount = targetBasis.length / targetCount;
  const gram = new Float64Array(targetCount * targetCount);

  for (let i = 0; i < targetCount; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = 0;

      for (let s = 0; s < sampleCount; s++) {
        const off = s * targetCount;

        sum += targetBasis[off + i] * targetBasis[off + j];
      }
      gram[i * targetCount + j] = sum;
      gram[j * targetCount + i] = sum;
    }
  }

  const lower = choleskyFactor(gram, targetCount);
  const reduction = new Float64Array(targetCount * sourceCount);
  const rhs = new Float64Array(targetCount);

  for (let sc = 0; sc < sourceCount; sc++) {
    for (let ti = 0; ti < targetCount; ti++) {
      let sum = 0;

      for (let s = 0; s < sampleCount; s++) {
        sum += targetBasis[s * targetCount + ti] * sourceBasis[s * sourceCount + sc];
      }
      rhs[ti] = sum;
    }
    const col = choleskySolveWithFactor(lower, rhs, targetCount);

    for (let ti = 0; ti < targetCount; ti++) {
      reduction[ti * sourceCount + sc] = col[ti];
    }
  }

  return reduction;
}

function choleskyFactor (matrix: Float64Array, n: number): Float64Array {
  const lower = new Float64Array(n * n);

  for (let i = 0; i < n; i++) {
    const iOff = i * n;

    for (let j = 0; j <= i; j++) {
      const jOff = j * n;
      let sum = matrix[iOff + j];

      for (let k = 0; k < j; k++) {
        sum -= lower[iOff + k] * lower[jOff + k];
      }
      lower[iOff + j] = i === j
        ? Math.sqrt(Math.max(sum, CHOLESKY_REGULARIZATION))
        : sum / lower[jOff + j];
    }
  }

  return lower;
}

function choleskySolveWithFactor (lower: Float64Array, rhs: Float64Array, n: number): Float64Array {
  const y = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const iOff = i * n;
    let sum = rhs[i];

    for (let k = 0; k < i; k++) {
      sum -= lower[iOff + k] * y[k];
    }
    y[i] = sum / lower[iOff + i];
  }

  const x = new Float64Array(n);

  for (let i = n - 1; i >= 0; i--) {
    let sum = y[i];

    for (let k = i + 1; k < n; k++) {
      sum -= lower[k * n + i] * x[k];
    }
    x[i] = sum / lower[i * n + i];
  }

  return x;
}
