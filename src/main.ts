import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/mona-sans/wdth.css';
import '@fontsource-variable/noto-sans-sc/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './styles/base.css';
import { timeline } from './chapters';
import { boot } from './engine/boot';

void boot(timeline);
