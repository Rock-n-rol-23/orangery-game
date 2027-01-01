/* Проверка вёрстки текущего экрана игры: надпись не выходит за окно, за карточку и за рамку своей кнопки, надписи не наезжают
   друг на друга, карточка целиком в окне, прокрутки по ширине нет. Выражение исполняется в странице (tools/sweep.py и
   tools/check-meta.py) и возвращает {items, bad}. */
(()=>{
  const vis=e=>{try{return e.checkVisibility({opacityProperty:true,visibilityProperty:true});}catch(x){return true;}};
  const all=[...document.querySelectorAll('#game text, #tour text')].filter(t=>t.textContent.trim()&&vis(t));
  const W=innerWidth,H=innerHeight,items=[],bad=[];
  const box=t=>{const r=t.getBoundingClientRect();return {l:r.left,r:r.right,t:r.top,b:r.bottom,w:r.width,h:r.height};};
  const card=document.querySelector('#cardg > rect'),cb=card&&card.getBoundingClientRect();
  all.forEach((t,i)=>{
    const b=box(t);if(!b.w||!b.h)return;
    const s=t.textContent.trim(),fit=t.hasAttribute('data-fs'),sq=t.hasAttribute('textLength');
    const toast=t.classList.contains('toast')||t.classList.contains('pop');
    items.push({i,s,w:+b.w.toFixed(1),l:+b.l.toFixed(1),t:+b.t.toFixed(1),fit,sq,toast,id:t.id||(t.parentNode&&t.parentNode.id)||''});
    if(b.l<-.5||b.r>W+.5)bad.push({k:'окно',s,l:+b.l.toFixed(1),r:+b.r.toFixed(1)});
    const inCard=t.closest('#cardg');
    if(inCard&&cb){if(b.l<cb.left+6||b.r>cb.right-6)bad.push({k:'карточка',s,over:+Math.max(cb.left+6-b.l,b.r-cb.right+6).toFixed(1)});
      if(b.t<-.5||b.b>H+.5)bad.push({k:'карточка по высоте',s,t:+b.t.toFixed(1),b:+b.b.toFixed(1)});}
    const btn=t.closest('.btn'),ring=btn&&btn.querySelector('rect.ring');
    if(ring){const r=ring.getBoundingClientRect();if(r.width&&b.l>=r.left-40&&b.r<=r.right+40&&(b.l<r.left+3||b.r>r.right-3))bad.push({k:'рамка',s,over:+Math.max(r.left+3-b.l,b.r-r.right+3).toFixed(1)});}
    if(sq)bad.push({k:'сжато по ширине',s});
  });
  const bs=all.map(box);
  for(let i=0;i<all.length;i++)for(let j=i+1;j<all.length;j++){
    const a=bs[i],b=bs[j];if(!a.w||!b.w)continue;
    if(all[i].classList.contains('toast')||all[j].classList.contains('toast')||all[i].classList.contains('pop')||all[j].classList.contains('pop'))continue;
    const ox=Math.min(a.r,b.r)-Math.max(a.l,b.l),oy=Math.min(a.b,b.b)-Math.max(a.t,b.t);
    if(ox>2&&oy>Math.min(a.h,b.h)*.45){
      const ia=!!all[i].closest('#cardg')||!!all[i].closest('#tour'),ib=!!all[j].closest('#cardg')||!!all[j].closest('#tour');
      if(ia!==ib)continue;                       /* надпись под затемнением карточки не считается */
      bad.push({k:'наезд',s:all[i].textContent.trim()+' | '+all[j].textContent.trim()});}
  }
  if(cb&&(cb.top<-.5||cb.bottom>H+.5))bad.push({k:'карточка не влезла',t:+cb.top.toFixed(1),b:+cb.bottom.toFixed(1),H});
  if(document.documentElement.scrollWidth>W+1)bad.push({k:'прокрутка по ширине',sw:document.documentElement.scrollWidth});
  return {items,bad};
})()
