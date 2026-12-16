import path from 'node:path';

export function checkMedia(root, mounts) {
  if (mounts?.length !== 2 || !['static', 'private'].every(name => {
    const source = path.join(root, 'backend', name);
    return mounts.some(m => (m.type ?? m.Type) === 'bind'
      && (m.target ?? m.Destination) === '/server/backend/' + name
      && (m.source ? m.source === source : [source, '/host_mnt' + source].includes(m.Source)));
  })) throw new Error('Production media mounts must match the release directory.');
}

export function productionLayout(root, services = {}) {
  if (!services.worker && !services.proxy) return false;
  const { medusa, worker, storefront } = services;
  if (!services.proxy || !medusa?.image || worker?.image !== medusa.image
    || medusa.environment?.MEDUSA_WORKER_MODE !== 'server'
    || worker.environment?.MEDUSA_WORKER_MODE !== 'worker'
    || worker.environment.DATABASE_URL !== medusa.environment.DATABASE_URL
    || worker.environment.REDIS_URL !== 'redis://redis:6379'
    || medusa.environment.REDIS_URL !== worker.environment.REDIS_URL
    || storefront?.volumes?.length || !storefront?.image
    || !services.redis?.volumes?.some(v => v.type === 'volume' && v.source && v.target === '/data')
    || services.init || services.mailpit) throw new Error('Unsupported production layout.');
  for (const service of [medusa, worker]) checkMedia(root, service.volumes);
  return true;
}
