var e=`<!doctype html>
<html>
<head>
<meta charset="utf-8">
</head>
<body></body>
</html>
`,t=new TextEncoder().encode(e).byteLength,n=null;typeof crypto<`u`&&crypto.subtle&&crypto.subtle.digest(`SHA-256`,new TextEncoder().encode(e)).then(e=>{n=Array.from(new Uint8Array(e),e=>e.toString(16).padStart(2,`0`)).join(``)}).catch(()=>void 0);function r(e){return e.size===t&&(n===null||e.sha256===n)}export{r as n,e as t};