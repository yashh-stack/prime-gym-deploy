if(window.parent!==window){
 const send=(type,args)=>window.parent.postMessage({isStreamlitMessage:true,type:'streamlit:'+type,...args},'*');
 const resize=()=>send('setFrameHeight',{height:Math.ceil(document.body.getBoundingClientRect().height)+8});
 window.addEventListener('message',e=>{if(e.source===window.parent&&e.data?.type==='streamlit:render')resize()});
 send('componentReady',{apiVersion:1});
 new ResizeObserver(resize).observe(document.body);
 resize()
}
