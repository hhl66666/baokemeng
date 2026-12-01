import { register } from 'node:module';
import { Window } from 'happy-dom';

register('../scripts/vue-loader.mjs', import.meta.url);
const host = new Window();
for (const name of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'SVGElement', 'Event']) {
  globalThis[name] = name === 'window' ? host : host[name];
}
host.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, fillText() {}, strokeText() {}, drawImage() {} });