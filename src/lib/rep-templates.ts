export function repTemplates(first:string,company:string,ar:boolean){
 const at=company?(ar?' في ':' at ')+company:''
 const hello=ar?'مرحبًا'+(first?' '+first:'')+'،\n\n':'Hi'+(first?' '+first:'')+',\n\n'
 return [
  ['Talentera',ar?'إدارة التوظيف مع تالنتيرا':'Recruitment with Talentera',ar?'تساعد تالنتيرا فريق التوظيف'+at+' على إدارة الطلبات والمقابلات في مكان واحد. هل يناسبك عرض قصير هذا الأسبوع؟':'Talentera brings applications, interviews and hiring decisions together for your team'+at+'. Would a short walkthrough this week be useful?'],
  ['Share profile',ar?'نبذة عن تالنتيرا':'Talentera company profile',ar?'يمكنك الاطلاع على نبذة عن تالنتيرا هنا: ':'Here is the Talentera profile for your team to review: '],
  ['New inbound',ar?'طلبك بخصوص تالنتيرا':'Your Talentera enquiry',ar?'شكرًا لتواصلك معنا. ما أهم تحديات التوظيف'+at+' حاليًا؟ وما الوقت المناسب لمكالمة قصيرة؟':'Thanks for reaching out. What would you most like to improve about hiring'+at+'? When would be a good time for a short call?']
 ].map(([label,subject,body])=>({label,subject,body:hello+body}))
}
