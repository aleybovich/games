'use strict';
/* Service registry: lets features cooperate without importing each other.
   A feature registers an object with sim.provide(name, api); others look it up with
   sim.service(name) at the moment they need it and must cope with null. Pure. */
(function () {
  /** `onProvide(name, api)` is called after each registration (used to emit "service:added"). */
  function createServices(onProvide) {
    const services = new Map();

    function provide(name, api) {
      if (typeof name !== 'string' || !name) throw new TypeError('sim.provide needs a service name');
      if (api == null) throw new TypeError('sim.provide("' + name + '") needs an object');
      services.set(name, api);
      if (onProvide) onProvide(name, api);
      return api;
    }

    function service(name) {
      return services.has(name) ? services.get(name) : null;
    }

    function names() {
      return Array.from(services.keys());
    }

    return { provide: provide, service: service, names: names };
  }

  window.SeaplaneApi = window.SeaplaneApi || {};
  window.SeaplaneApi.createServices = createServices;
})();
