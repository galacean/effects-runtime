import { AnimationClip, AnimationGraphAsset, Animator, Composition, GraphInstance, ParticleSystem, Player, VFXItem, createValueGetter, spec } from '@galacean/effects';
import type { BezierCurve } from '@galacean/effects';
import { Blender } from '../../../../../../packages/effects-core/src/plugins/animation-graph/blender';
import { Pose } from '../../../../../../packages/effects-core/src/plugins/animation-graph/pose';
const { expect } = chai;

describe('core/animation-graph/particle clip restart', () => {
  let player: Player;
  let composition: Composition;
  let root: VFXItem;
  let emitter: VFXItem;
  let particle: ParticleSystem;
  let animator: Animator;
  let restarts: number;

  beforeEach(() => {
    player = new Player({ canvas: document.createElement('canvas'), manualRender: true });
    composition = new Composition(player.engine);
    root = new VFXItem(player.engine);
    root.name = 'root';
    root.setParent(composition.sceneRoot);
    emitter = new VFXItem(player.engine);
    emitter.name = 'emitter';
    emitter.duration = 2;
    emitter.setParent(root);
    particle = emitter.addComponent(ParticleSystem);
    // Exercise real particle reset/burst state without allocating a particle mesh.
    Object.assign(particle, {
      renderer: { reset () {}, disposeMeshes () {} },
      emission: { rateOverTime: { getValue: () => 0 }, bursts: [{ reset () {} }] },
    });
    restarts = 0;
    const restart = particle.restart.bind(particle);

    particle.restart = () => {
      restarts++;

      return restart();
    };
    animator = root.addComponent(Animator);
  });
  afterEach(() => player.dispose());

  function clip (values: [number, number][]) {
    const result = new AnimationClip(player.engine);

    result.duration = 2;
    result.floatCurves.push({ path: 'emitter', className: 'VFXItem', property: 'isActive',
      keyFrames: createValueGetter([spec.ValueType.BEZIER_CURVE, values.map(([t, v]) => [spec.BezierKeyframeType.HOLD, [t, v], spec.BezierKeyframeType.HOLD])]) as BezierCurve });

    return result;
  }
  function setup (idleActive = false, delayed = false, mixDuration = 0, loop = false) {
    const graph = new AnimationGraphAsset(player.engine);

    graph.rootNodeIndex = 2;
    graph.controlParameterIDs = ['play', 'back'];
    graph.parameterLookupMap.set('play', 0);
    graph.parameterLookupMap.set('back', 1);
    graph.graphDataSet.resources = [clip([[0, Number(idleActive)]]), clip(delayed ? [[0, 0], [0.5, 1], [1.5, 0], [1.75, 1]] : [[0, 1]])];
    const N = spec.NodeDataType;
    const nodes = [
      { type: N.ControlParameterTriggerNodeData }, { type: N.ControlParameterTriggerNodeData },
      { type: N.StateMachineNodeData, machineName: 'test', defaultStateIndex: 0, stateDatas: [
        { stateNodeIndex: 3, transitionDatas: [{ transitionNodeIndex: 7, conditionNodeIndex: 0, targetStateIndex: 1 }] },
        { stateNodeIndex: 5, transitionDatas: [{ transitionNodeIndex: 8, conditionNodeIndex: 1, targetStateIndex: 0 }] },
      ] },
      { type: N.StateNodeData, stateName: 'idle', childNodeIndex: 4 },
      { type: N.AnimationClipNodeData, dataSlotIndex: 0, loopAnimation: false },
      { type: N.StateNodeData, stateName: 'effect', childNodeIndex: 6 },
      { type: N.AnimationClipNodeData, dataSlotIndex: 1, loopAnimation: loop },
      { type: N.TransitionNodeData, targetStateNodeIndex: 5, duration: mixDuration },
      { type: N.TransitionNodeData, targetStateNodeIndex: 3, duration: mixDuration },
    ];

    graph.nodeDatas = nodes.map((data, index) => {
      const node = AnimationGraphAsset.createNodeData(data.type);

      node.load({ ...data, index } as spec.GraphNodeData);

      return node;
    });
    animator.graphInstance = new GraphInstance(graph, root);
    animator.onUpdate(0);
  }
  function tick (seconds = 0.1, trigger?: string) {
    if (trigger) {animator.setTrigger(trigger);}
    animator.onUpdate(seconds * 1000);
  }

  it('restarts a partially played or frozen emitter on repeated entry to the same clip', () => {
    setup();
    expect(emitter.isActive).equals(false);
    tick(0.1, 'play');
    expect(restarts).equals(1);
    Object.assign(particle, { time: 0.75, frozen: true });
    expect(particle.time).equals(0.75);
    tick();
    expect(restarts).equals(1);
    tick(0.1, 'back');
    expect(emitter.isActive).equals(false);
    tick(0.1, 'play');
    expect(restarts).equals(2);
    expect(particle.time).equals(0);
    expect(particle.isFrozen()).equals(false);
  });
  it('restarts when both clips keep the same emitter active', () => {
    setup(true);
    expect(restarts).equals(1);
    tick(0.1, 'play');
    expect(restarts).equals(2);
    tick();
    expect(restarts).equals(2);
  });
  it('waits for delayed activation and restarts on a second active window', () => {
    setup(false, true);
    tick(0.1, 'play');
    expect(restarts).equals(0);
    tick(0.5);
    expect(restarts).equals(1);
    tick(0.95);
    expect(emitter.isActive).equals(false);
    tick(0.25);
    expect(restarts).equals(2);
  });
  it('ignores zero-weight entry and does not restart every frame during a crossfade', () => {
    setup(false, false, 0.5);
    tick(0.1, 'play');
    expect(restarts).equals(0);
    for (let i = 0; i < 7; i++) {tick(0.1);}
    expect(restarts).equals(1);
    tick(0.1, 'back');
    for (let i = 0; i < 7; i++) {tick(0.1);}
    expect(restarts).equals(1);
    expect(emitter.isActive).equals(false);
  });
  it('restarts looping playback once per loop', () => {
    setup(false, false, 0, true);
    tick(0.1, 'play');
    for (let i = 0; i < 22; i++) {tick(0.1);}
    expect(restarts).equals(2);
  });
  it('does not turn an ordinary item activation toggle into particle restart', () => {
    setup();
    emitter.setActive(true);
    emitter.setActive(false);
    expect(restarts).equals(0);
  });
  it('restarts after a layer temporarily drops its activation binding', () => {
    setup(true);
    const graph = animator.graphInstance!;
    const result = graph.evaluateGraph(0);
    const owner = result.pose.activationOwners.get(0)!;

    // Reuse a sampled pose to model a layer dropping out without another explicit owner.
    graph.evaluateGraph = () => result;
    result.pose.activationOwners.clear();
    result.pose.floatPropertyValues[0] = 0;
    tick();
    expect(emitter.isActive).equals(false);
    result.pose.activationOwners.set(0, owner);
    result.pose.floatPropertyValues[0] = 1;
    tick();
    expect(restarts).equals(2);
  });

  it('clears real burst particles and can emit them again after restart', async () => {
    const scene = await player.loadScene({
      version: '1.5', type: 'mars', compositionId: 1, plugins: [], images: [],
      compositions: [{ id: 1, name: 'particles', duration: 3, endBehavior: 4,
        camera: { fov: 60, far: 40, near: 0.1, position: [0, 0, 8], clipMode: 1 },
        items: [{ id: 2, name: 'burst', type: '2', duration: 2, endBehavior: 4, delay: 0,
          content: { options: { duration: 2, maxCount: 20, startLifetime: 1, startSize: 0.1, startSpeed: 0, startColor: [8, [255, 200, 80]], renderLevel: 'B+' },
            shape: { type: 0, radius: 0, arc: 360 }, emission: { rateOverTime: 0, bursts: [{ time: 0, count: 6 }] } } }] }],
    });

    player.gotoAndStop(0.2);
    const system = scene.getItemByName('burst')!.getComponent(ParticleSystem);

    expect(system.particleCount).equals(6);
    expect(system.restart()).equals(true);
    expect(system.particleCount).equals(0);
    expect(system.time).equals(0);
    system.simulate(0.2);
    expect(system.particleCount).equals(6);
    // Bind the loaded GPU emitter to a real state graph and replay it twice.
    emitter = scene.getItemByName('burst')!;
    emitter.name = 'emitter';
    root = emitter.parent!;
    animator = root.addComponent(Animator);
    setup();
    for (let round = 0; round < 2; round++) {
      tick(0.1, 'play');
      expect(system.particleCount).equals(0);
      expect(system.isFrozen()).equals(false);
      system.simulate(0.2);
      expect(system.particleCount).equals(6);
      tick(0.1, 'back');
      expect(emitter.isActive).equals(false);
    }
  });

  it('copies and blends ownership for layers in place, including zero additive weight', () => {
    setup(true);
    const skeleton = animator.graphInstance!.skeleton;
    const source = new Pose(skeleton);
    const target = new Pose(skeleton);
    const a = {}, b = {};

    source.activationOwners.set(0, a);
    target.activationOwners.set(0, b);
    source.floatPropertyValues[0] = target.floatPropertyValues[0] = 1;
    const copy = new Pose(skeleton);

    copy.copyFrom(source);
    expect(copy.activationOwners.get(0)).equals(a);
    Blender.additiveBlend(copy, target, 0, copy);
    expect(copy.activationOwners.get(0)).equals(a);
    Blender.localBlend(copy, target, 0.2, copy);
    expect(copy.activationOwners.get(0)).equals(b);
    target.floatPropertyValues[0] = 0;
    Blender.localBlend(source, target, 0.5, copy);
    expect(copy.activationOwners.get(0)).equals(a);
  });
});
