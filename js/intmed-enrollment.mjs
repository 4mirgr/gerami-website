const roles=[
 ['دانشجوی پزشکی','Medical student'],['اینترن','Intern'],['پزشکی عمومی','General practitioner'],
 ['رزیدنت سال ۱','Resident year 1'],['رزیدنت سال ۲','Resident year 2'],['رزیدنت سال ۳','Resident year 3'],['رزیدنت سال ۴','Resident year 4'],
 ['پرستار','Nurse'],['متخصص','Specialist'],['فلوشیپ','Fellow'],['فوق تخصص','Subspecialist'],['سایر','Other']
];
export function initIntmedEnrollment(host){
 if(!host)throw new TypeError('IntMed enrollment requires a host');
 const doc=host.ownerDocument,root=doc.documentElement,text=(fa,en)=>root.lang==='en'?en:fa;
 const node=tag=>doc.createElement(tag),legend=node('legend'),roleLabel=node('label'),roleTitle=node('span'),degree=node('select'),fieldLabel=node('label'),fieldTitle=node('span'),specialty=node('input'),help=node('small');
 degree.name='degree';degree.id='intmed-signup-degree';degree.required=true;
 specialty.name='specialty';specialty.id='intmed-signup-specialty';specialty.type='text';specialty.minLength=2;specialty.maxLength=120;specialty.autocomplete='off';
 help.id='intmed-enrollment-help';help.className='account-small';specialty.setAttribute('aria-describedby',help.id);
 const placeholder=node('option');placeholder.value='';placeholder.disabled=true;placeholder.selected=true;degree.append(placeholder);
 for(const [fa] of roles){const option=node('option');option.value=fa;degree.append(option);}
 const optional=[
  {name:'province',fa:'استان (اختیاری)',en:'Province (optional)',type:'text',max:80,autocomplete:'address-level1'},
  {name:'idNumber',fa:'کد نظام پزشکی / شماره دانشجویی (اختیاری)',en:'Medical or student ID (optional)',type:'text',max:24,autocomplete:'off',inputmode:'numeric'},
  {name:'phone',fa:'شماره موبایل (اختیاری)',en:'Mobile number (optional)',type:'tel',max:24,autocomplete:'tel',inputmode:'tel'}
 ].map(config=>{
  const label=node('label'),title=node('span'),input=node('input');
  Object.assign(input,{name:config.name,id:'intmed-signup-'+config.name,type:config.type,maxLength:config.max,autocomplete:config.autocomplete});
  if(config.inputmode){input.inputMode=config.inputmode;input.dir='ltr';}
  input.addEventListener('input',()=>{
   if(config.name!=='province')input.value=input.value.replace(/[۰-۹٠-٩]/g,digit=>String(digit.charCodeAt(0)>0x6ef?digit.charCodeAt(0)-0x6f0:digit.charCodeAt(0)-0x660));
   render();
  });
  label.append(title,input);return {...config,label,title,input};
 });
 roleLabel.append(roleTitle,degree);fieldLabel.append(fieldTitle,specialty);host.replaceChildren(legend,roleLabel,fieldLabel,...optional.map(field=>field.label),help);host.disabled=false;host.hidden=false;
 function render(){
  const other=degree.value==='سایر',value=specialty.value.trim();
  legend.textContent=text('اطلاعات تحصیلی و حرفه‌ای','Education and professional details');
  roleTitle.textContent=text('مدرک و مقطع تحصیلی (خوداظهاری)','Degree and training stage (self-reported)');
  placeholder.textContent=text('نقش یا سال آموزشی را انتخاب کنید','Choose your learning role or year');
  [...degree.options].slice(1).forEach((option,index)=>option.textContent=text(...roles[index]));
  fieldTitle.textContent=other?text('رشته یا حوزه تحصیلی (الزامی)','Field of study (required)'):text('رشته یا حوزه تحصیلی (اختیاری)','Field of study (optional)');
  specialty.placeholder=text('نام رشته یا حوزه تحصیلی','Name your field of study');
  specialty.required=other;specialty.setAttribute('aria-required',String(other));
  const invalid=(value||other)&&(value.length<2||value.length>120||value==='سایر'||value.toLowerCase()==='other'||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/u.test(value)||!/[\p{L}]/u.test(value));
  specialty.setCustomValidity(invalid?text('نام رشته معتبر را در ۲ تا ۱۲۰ نویسه وارد کنید.','Enter a valid field of study using 2–120 characters.'):'');
  for(const field of optional){
   field.title.textContent=text(field.fa,field.en);
   const value=field.input.value.trim(),normalized=value.replace(field.name==='phone'?/[ ()-]/g:/ /g,'');
   const invalid=value&&(field.name==='province'?(value.length<2||!/[\p{L}]/u.test(value)||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/u.test(value)):!(field.name==='phone'?/^\+?[0-9]{7,15}$/:/^[0-9]{1,24}$/).test(normalized));
   field.input.setCustomValidity(invalid?text('اطلاعات این بخش را بررسی کنید یا خالی بگذارید.','Check this field or leave it blank.'):'');
  }
  help.textContent=text('برای سایر، نام رشته الزامی است. رزیدنت‌ها سال یک تا چهار را انتخاب کنند. این اطلاعات خوداظهاری است و نقش حساب، تأیید حرفه‌ای یا مجوز دسترسی ایجاد نمی‌کند.','Other requires a field of study. Residents should select year 1–4. These details are self-reported and do not grant an account role, professional verification or access.');
 }
 degree.addEventListener('change',render);specialty.addEventListener('input',render);
 const observer=new MutationObserver(render);observer.observe(root,{attributes:true,attributeFilter:['lang']});render();
 return {render,destroy(){observer.disconnect();degree.removeEventListener('change',render);specialty.removeEventListener('input',render);host.replaceChildren();host.hidden=true;host.disabled=true;}};
}
