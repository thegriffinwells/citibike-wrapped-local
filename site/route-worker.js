import { createRouter } from './router.js';

self.onmessage = async ({data}) => {
    try {
        const route = await createRouter();
        const lines = data.map(([a,b],i) => {
            if (i % 100 === 0) self.postMessage({done:i});
            return route(a,b);
        });
        self.postMessage({lines});
    } catch {
        self.postMessage({failed:true});
    }
};
