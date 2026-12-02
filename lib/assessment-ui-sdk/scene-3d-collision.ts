import { add, dot, mul, norm, sub, type CollisionBody, type Vec3 } from "./scene-3d-model";

type CollisionEvent = { time: number; bodies: CollisionBody[] };
export type CollisionTimeline = { events: CollisionEvent[]; end: number; limited: boolean };
const MAX_EVENTS = 160;

function contactTime(a: CollisionBody, b: CollisionBody): number {
  const position = sub(b.position, a.position), velocity = sub(b.velocity, a.velocity);
  const radius = a.radius + b.radius;
  const approach = dot(position, velocity), speedSquared = dot(velocity, velocity);
  if (approach >= -1e-12 * radius || speedSquared === 0) return Infinity;
  const closest = -approach / speedSquared;
  const perpendicular = add(position, mul(velocity, closest));
  const perpendicularSquared = dot(perpendicular, perpendicular), radiusSquared = radius ** 2;
  const chordSquared = radiusSquared - perpendicularSquared;
  // Measure grazing tolerance at contact scale, independent of the distance travelled.
  if (chordSquared <= Number.EPSILON * Math.max(radiusSquared, perpendicularSquared)) return Infinity;
  return Math.max(0, closest - Math.sqrt(chordSquared / speedSquared));
}

const advance = (bodies: CollisionBody[], dt: number) =>
  bodies.map(body => ({ ...body, position: add(body.position, mul(body.velocity, dt)) }));

/** Exact time of impact for free hard spheres. Simultaneous contacts resolve in body order. */
export function buildCollisionTimeline(initial: CollisionBody[], restitution: number, duration: number): CollisionTimeline {
  const events: CollisionEvent[] = [{ time: 0, bodies: initial }];
  let bodies = initial, time = 0;
  for (let count = 0; count < MAX_EVENTS; count++) {
    let next = Infinity, pair: [number, number] | undefined;
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      const dt = contactTime(bodies[i], bodies[j]);
      if (dt < next) {
        pair = [i, j];
        next = dt;
      }
    }
    if (!pair || time + next > duration) return { events, end: duration, limited: false };
    time += next;
    bodies = advance(bodies, next);
    const [i, j] = pair;
    const a = bodies[i], b = bodies[j];
    const separation = sub(b.position, a.position);
    const normal = mul(separation, 1 / norm(separation));
    const closing = dot(sub(a.velocity, b.velocity), normal);
    const impulse = (1 + restitution) * closing / (1 / a.mass + 1 / b.mass);
    a.velocity = sub(a.velocity, mul(normal, impulse / a.mass));
    b.velocity = add(b.velocity, mul(normal, impulse / b.mass));
    events.push({ time, bodies });
  }
  return { events, end: time, limited: true };
}

export function sampleCollision(timeline: CollisionTimeline, time: number) {
  const at = Math.min(Math.max(time, 0), timeline.end);
  let index = timeline.events.length - 1;
  while (index > 0 && timeline.events[index].time > at) index--;
  const last = timeline.events[index];
  const bodies = advance(last.bodies, at - last.time);
  const trails = bodies.map((body, i): Vec3[] => [
    ...timeline.events.slice(0, index + 1).map(event => event.bodies[i].position),
    body.position,
  ]);
  return { bodies, trails };
}
