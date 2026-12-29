precision highp float;

attribute vec3 aPos;
attribute vec2 aUV;

varying vec2 vTexCoord;
varying vec3 vParams;
varying vec4 vColor;

// 运行时由 FFDComponent 通过宏覆盖（最高支持 20），此处 13 仅作无宏兜底默认值
#ifndef MAX_BLOCK_NUM
#define MAX_BLOCK_NUM 13
#endif
#ifndef MAX_CONTROL_POINTS
#define MAX_CONTROL_POINTS (MAX_BLOCK_NUM * MAX_BLOCK_NUM)
#endif
#define EPSILON 1e-6
#define MAX_K ((MAX_BLOCK_NUM - 1) / 2)

uniform mat4 effects_ObjectToWorld;
uniform mat4 effects_MatrixV;
uniform mat4 effects_MatrixVP;
uniform vec3 _ControlPoints[MAX_CONTROL_POINTS];
uniform vec3 _BoundMin;
uniform vec3 _BoundMax;
uniform vec2 _Size;
uniform vec3 _Scale;
uniform vec4 _Color;
uniform vec4 _TexParams;//transparentOcclusion blending renderMode maskMode
uniform vec4 _TexOffset;// x y sx sy
uniform int _ColNum;   // 列数量（行控制点数）
uniform int _RowNum;   // 行数量（列控制点数）

#ifdef ENV_EDITOR
uniform vec4 uEditorTransform;
#endif

// 计算二项式系数 C(n, k)
float binomialCoefficient(int n, int k) {
  // 减少循环次数：C(n, k) == C(n, n-k)
  if(k > n - k)
    k = n - k;

  float result = 1.0;

  for(int i = 1; i <= MAX_K; ++i) {
    if(i > k) break;
    result *= float(n - i + 1) / float(i);
  }
  return result;
}

// 计算 n 阶第 k 项的基函数值 Bernstein(n, k, t)
float bernstein(int n, int k, float t) {
  // t 截断至 [0, 1] 范围
  t = clamp(t, 0.0, 1.0);
  
  if(k < 0 || k > n) return 0.0; 

  // 端点精度处理，同时规避 GLSL ES 中 pow(0.0, k) 的未定义行为
  if(abs(t) < EPSILON)
    return k == 0 ? 1.0 : 0.0;
  else if(abs(t - 1.0) < EPSILON)
    return k == n ? 1.0 : 0.0;

  // 计算公式：C(n, k) * t^k * (1-t)^(n-k)
  float coeff = binomialCoefficient(n, k);
  float tk = (k == 0) ? 1.0 : pow(t, float(k));
  float tnk = ((n - k) == 0) ? 1.0 : pow(1.0 - t, float(n - k));
  return coeff * tk * tnk;
}

vec3 bezierSurface(vec3 originalPos) {
  // 判断点是否在包围盒内，不在则直接返回原始位置
  bool isInBoundingBox =
    originalPos.x >= _BoundMin.x - EPSILON && originalPos.x <= _BoundMax.x + EPSILON &&
    originalPos.y >= _BoundMin.y - EPSILON && originalPos.y <= _BoundMax.y + EPSILON &&
    originalPos.z >= _BoundMin.z - EPSILON && originalPos.z <= _BoundMax.z + EPSILON;

  if(!isInBoundingBox) {
    return originalPos;
  }

  float u = (originalPos.x - _BoundMin.x) / (_BoundMax.x - _BoundMin.x);
  float v = (originalPos.y - _BoundMin.y) / (_BoundMax.y - _BoundMin.y);

  vec3 newPos = vec3(0.0);
  float buCache[MAX_BLOCK_NUM];

  for(int col = 0; col < MAX_BLOCK_NUM; ++col) {
    if(col >= _ColNum)
      break;
    buCache[col] = bernstein(_ColNum - 1, col, u);
  }

  for(int row = 0; row < MAX_BLOCK_NUM; ++row) {
    if(row >= _RowNum)
      break;
    float bv = bernstein(_RowNum - 1, row, v);
    for(int col = 0; col < MAX_BLOCK_NUM; ++col) {
      if(col >= _ColNum)
        break;
      int idx = row * _ColNum + col;
      newPos += _ControlPoints[idx] * buCache[col] * bv;
    }
  }
  return newPos;
}

void main() {
  vec4 texParams = _TexParams;
  vTexCoord = vec2(aUV.xy * _TexOffset.zw + _TexOffset.xy);
  vColor = _Color;
  vParams = vec3(texParams.w, texParams.y, texParams.x);
  if(texParams.z == 1.0) {
      vec3 pos = vec3(aPos.xy * _Size, aPos.z);
      vec3 newPos = bezierSurface(pos);
      gl_Position = effects_MatrixVP * effects_ObjectToWorld * vec4(newPos, 1.0);
  } else { // Billboard
    // 先在局部空间做 FFD 变形
    vec3 localPos = vec3(aPos.xy * _Size, aPos.z);
    vec3 deformedPos = bezierSurface(localPos);

    // 再用变形后的局部坐标做 Billboard
    mat4 view = effects_MatrixV;
    vec3 camRight = vec3(view[0][0], view[1][0], view[2][0]);
    vec3 camUp = vec3(view[0][1], view[1][1], view[2][1]);
    vec3 camNormal = vec3(view[0][2], view[1][2], view[2][2]);
    vec3 worldPosition = vec3(effects_ObjectToWorld * vec4(0.0, 0.0, 0.0, 1.0));
    vec3 vertexPosition = worldPosition
      + camRight * deformedPos.x * _Scale.x
      + camUp * deformedPos.y * _Scale.y
      + camNormal * deformedPos.z * _Scale.z;

    gl_Position = effects_MatrixVP * vec4(vertexPosition, 1.0);
  }

#ifdef ENV_EDITOR
  gl_Position = vec4(gl_Position.xy * uEditorTransform.xy + uEditorTransform.zw * gl_Position.w, gl_Position.zw);
#endif
}