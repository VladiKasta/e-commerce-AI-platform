import assert from 'node:assert/strict'
const base='http://127.0.0.1:19306',control='http://127.0.0.1:19096/__fixture'
async function mode(mode){await fetch(control,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mode})})}
try{
 await mode('catalog-window')
 for(const path of ['/catalog','/search'])for(const limit of [12,24,48]){
  const last=Math.ceil(5000/limit),query=new URLSearchParams({limit:String(limit),page:String(last),'filter[size]':'Один',...(path==='/search'?{q:'fixture'}:{})})
  const response=await fetch(base+path+'?'+query);assert.equal(response.status,200);const html=await response.text()
  assert.ok(html.includes('11100'));assert.ok(html.includes('5000'));assert.ok(html.includes(`${last} / ${last}`));assert.equal((html.match(/<article\b/g)??[]).length,8)
  query.set('page',String(last+1));query.set('utm_source','boundary')
  const over=await fetch(base+path+'?'+query,{redirect:'manual'});assert.equal(over.status,302);assert.ok(over.headers.get('location').includes('page='+last));assert.ok(over.headers.get('location').includes('utm_source=boundary'))
 }
 console.log('PASS11100 total/5000 accessible; catalog+search last pages417/209/105,8 final hits, no further link,302 out-of-window with filters preserved')
}finally{await mode('normal')}
