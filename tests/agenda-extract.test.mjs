import test from 'node:test'
import assert from 'node:assert/strict'
import {extractAgenda} from '../src/lib/agenda-extract.ts'
import {agendaRows} from '../src/lib/insight-opportunities.ts'

const p={'@type':'Person',name:'Salma Noor',jobTitle:'Director of HR',worksFor:{'@type':'Organization',name:'Acme',url:'https://www.acme.org/company'}}
const wrap=obj=>'<script type="application/ld+json">'+JSON.stringify(obj)+'</script>'
const event={'@type':'Event',name:'Hiring in Riyadh',performer:p}
const tsv='Salma Noor\tDirector of HR\tAcme\tHiring in Riyadh\tacme.org'
const heading='<tr><th>Session title</th><th>Speaker</th><th>Role</th><th>Company</th><th>Domain</th></tr>'
const row='<tr><td>Hiring in Riyadh</td><td><strong>Salma Noor</strong></td><td>Director of HR</td><td>Acme</td><td>acme.org</td></tr>'

test('JSON-LD events and their own speakers only, never unrelated people or attendees',()=>{
  assert.equal(extractAgenda(wrap(event)),tsv)
  assert.equal(extractAgenda(wrap({'@graph':[
    {'@type':'BusinessEvent',name:'Hiring in Riyadh',speaker:[{'@id':'#speaker'}]},
    {...p,'@id':'#speaker',worksFor:{'@id':'#employer'}},
    {...p.worksFor,'@id':'#employer'},p
  ]})),tsv)
  assert.equal(extractAgenda(wrap({'@type':'Event',name:'Hiring in Riyadh',attendee:p})),'')
  for(const person of [{...p,'@type':'Organization'},{...p,jobTitle:''},{...p,worksFor:[]},{...p,worksFor:[p.worksFor,p.worksFor]}]){
    assert.equal(extractAgenda(wrap({...event,performer:person})),'')
  }
})

test('Arabic and English header mapping, de-duplication and unsupported layout fallback',()=>{
  const arabic='<table><tr><th>اسم المتحدث</th><th>جهة العمل</th><th>المنصب</th><th>موضوع الجلسة</th></tr>'+
    '<tr><td>نورا حسن</td><td>النور</td><td>مديرة الاستقطاب</td><td>توظيف&nbsp;الخريجين</td></tr></table>'
  const text=extractAgenda(wrap(event)+'<table>'+heading+row+'</table>'+arabic)
  assert.equal(text,tsv+'\nنورا حسن\tمديرة الاستقطاب\tالنور\tتوظيف الخريجين')
  assert.equal(agendaRows(text).list.length,2)
  assert.equal(extractAgenda('<table>'+row+'</table>'),'')
  assert.equal(extractAgenda('<table>'+heading.replace('Role','Email')+row+'</table>'),'')
})

test('drops untrusted markup, private details and unsafe rows; returns bounded TSV',()=>{
  const body='<table>'+heading+row+'</table>'
  assert.equal(extractAgenda('<script>'+body+'</script><!--'+body+'--><template>'+body+'</template>'),'')
  assert.equal(extractAgenda(body.replace('Salma Noor','p@acme.org')),'')
  assert.equal(extractAgenda(body.replace('Salma Noor','&#61;FORMULA')),'')
  assert.equal(extractAgenda(body.replace('Salma Noor','&#60;script&#62;')),'')
  assert.equal(extractAgenda(body.replace('Salma Noor','123456789 Phone')),'')
  const raw='<table>'+heading+Array.from({length:160},(_,i)=>row.replace('Salma Noor','Speaker '+i)).join('')+'</table>'
  assert.equal(extractAgenda(raw).split('\n').length,100)
  assert.equal(extractAgenda('x'.repeat(1_048_577)+body),'')
})
