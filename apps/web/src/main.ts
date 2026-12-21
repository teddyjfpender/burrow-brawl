import { App } from './app.js';
import './styles.css';

const root = document.getElementById('app');
if (!root) throw new Error('#app missing');
const app = new App(root);
void app.init();
