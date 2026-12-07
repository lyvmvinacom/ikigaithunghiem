import {mountJftPractice} from './jft-a2/app.js';
const host=document.getElementById('jftPracticeHost');const controller=new AbortController();window.addEventListener('pagehide',()=>controller.abort(),{once:true});
mountJftPractice(host,{signal:controller.signal}).catch(e=>{const root=host.shadowRoot||host;root.textContent='Không mở được phòng luyện thi: '+e.message;});
