/* Отметка тестовой сборки для GitHub Pages. В игру для Яндекс Игр не попадает: её вставляет только tools/deploy-pages.mjs.
   - <meta name="orangery-build">: коммит и время сборки, по ним видно, какая версия выложена;
   - метка «сборка abc1234 · 22.11 22:39» в левом нижнем углу, не мешает нажатиям;
   - самообновление: при открытии и при возврате во вкладку страница спрашивает сайт мимо кеша, какая сборка там лежит,
     и если новее — перезагружается. Браузер иначе держит старую копию до 10 минут (Cache-Control: max-age=600 у GitHub Pages).
     Не больше одной перезагрузки на каждую новую сборку за сеанс, чтобы не попасть в круг, если сеть отдаёт старую копию. */
const META = /<meta name="orangery-build"[^>]*>\n?/g;
const BLOCK = /<!--orangery-build-->[\s\S]*?<!--\/orangery-build-->\n?/g;

export function stampPage(html, sha, stamp) {
  if (!/<\/title>/.test(html)) throw new Error('в странице нет title: некуда вписать отметку сборки');
  if (!/<\/body>/.test(html)) throw new Error('в странице нет </body>: некуда вставить метку сборки');
  const clean = html.replace(META, '').replace(BLOCK, '');
  const block = `<!--orangery-build-->
<div id="orangery-build-label" aria-hidden="true" style="position:fixed;left:8px;bottom:6px;z-index:50;pointer-events:none;font:11px/1.4 system-ui,sans-serif;color:rgba(255,255,255,.85);background:rgba(0,0,0,.38);padding:1px 7px;border-radius:8px"></div>
<script>/*orangery-update*/(function(){
var cur='${sha}',at='${stamp}',el=document.getElementById('orangery-build-label');
try{var d=new Date(at),z=function(v){return String(v).padStart(2,'0')};el.textContent='сборка '+cur+' · '+z(d.getDate())+'.'+z(d.getMonth()+1)+' '+z(d.getHours())+':'+z(d.getMinutes());}catch(e){el.textContent='сборка '+cur;}
function check(){
  fetch(location.pathname+'?build-check='+Date.now(),{cache:'no-store'}).then(function(r){return r.ok?r.text():''}).then(function(t){
    var m=t.match(/name="orangery-build" content="(\\w+)/);if(!m||m[1]===cur)return;
    var key='orangery-reloaded-'+m[1];try{if(sessionStorage.getItem(key))return;sessionStorage.setItem(key,'1');}catch(e){return;}
    fetch(location.href,{cache:'reload'}).catch(function(){}).then(function(){location.reload();});
  }).catch(function(){});
}
check();document.addEventListener('visibilitychange',function(){if(!document.hidden)check();});
})();</script>
<!--/orangery-build-->
`;
  return clean
    .replace(/(<\/title>)/, `$1\n<meta name="orangery-build" content="${sha} ${stamp}">`)
    .replace(/<\/body>/, block + '</body>');
}
