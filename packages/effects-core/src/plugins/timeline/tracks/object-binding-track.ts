import * as spec from '@galacean/effects-specification';
import { effectsClass } from '../../../decorators';
import { TrackAsset } from '../track';

/**
 * @since 2.0.0
 */
@effectsClass(spec.DataType.ObjectBindingTrack)
export class ObjectBindingTrack extends TrackAsset {}
