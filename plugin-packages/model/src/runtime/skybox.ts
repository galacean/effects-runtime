import type { Material } from '@galacean/effects';
import { glContext } from '@galacean/effects';
import { PMaterialType } from './common';
import { PMaterialBase } from './material';

/**
 * 天空盒材质类
 */
export class PMaterialSkyboxFilter extends PMaterialBase {
  override materialType = PMaterialType.skyboxFilter;

  override setMaterialStates (material: Material) {
    material.depthTest = true;
    material.depthFunc = glContext.LEQUAL;
    material.depthMask = false;
    material.culling = false;
    material.blending = false;
  }
}
