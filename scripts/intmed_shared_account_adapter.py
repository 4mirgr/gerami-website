"""Opt the pinned IntMed public copy into the existing HttpOnly website identity.

The original source checkout is immutable. Unknown upstream shapes fail closed.
This adapter never substitutes approved/entitled profiles or exports credentials.
"""
from pathlib import Path
import hashlib
import json
import re

ADAPTED_FILES=('index.html','js/intmed-backend.js','js/intmed-content-review.js','js/intmed-support.js','js/intmed-login.js','js/intmed-pwa.js')
SCRIPT_FILES=('config.js','js/intmed-backend.js','js/intmed-content-review.js','js/intmed-theme.js','js/intmed-registration.js','js/intmed-login.js','js/intmed-datetime.js','js/intmed-exams.js','js/intmed-library.js','js/intmed-dashboard.js','js/intmed-support.js','js/intmed-motion.js','js/intmed-app.js','js/intmed-pwa.js')


def _once(source,needle,replacement):
    if source.count(needle)!=1:
        raise ValueError('IntMed shared-account adapter: upstream contract changed: '+needle[:80])
    return source.replace(needle,replacement,1)


def patch_backend(source):
    hooks={
      '  function session(){': 'if(global.INTMED_SHARED_AUTH)return global.INTMED_SHARED_AUTH.session;',
      '  function saveSession(value){': 'if(global.INTMED_SHARED_AUTH){global.INTMED_SHARED_AUTH.session=value?{user:value.user,shared:true}:null;return;}',
      '  function setSessionPersistence(persistent){': 'if(global.INTMED_SHARED_AUTH)return;',
      '  function isSessionPersistent(){': 'if(global.INTMED_SHARED_AUTH)return false;',
      '  function request(path, options){': 'if(global.INTMED_SHARED_AUTH)return global.INTMED_SHARED_AUTH.request(path,options);',
      '  function signIn(username, password){': 'if(global.INTMED_SHARED_AUTH)return global.INTMED_SHARED_AUTH.openLogin();',
      '  function refreshSession(){': 'if(global.INTMED_SHARED_AUTH)return global.INTMED_SHARED_AUTH.refresh();',
      '  function signUp(email, password, metadata){': 'if(global.INTMED_SHARED_AUTH)return global.INTMED_SHARED_AUTH.openLogin("signup");',
      '  function resetPassword(email){': 'if(global.INTMED_SHARED_AUTH)return global.INTMED_SHARED_AUTH.recover(email);',
      '  function captureRecoverySession(){': 'if(global.INTMED_SHARED_AUTH)return false;',
      '  function updatePassword(password){': 'if(global.INTMED_SHARED_AUTH)return global.INTMED_SHARED_AUTH.updatePassword(password);',
      '  function signOut(){': 'if(global.INTMED_SHARED_AUTH)return global.INTMED_SHARED_AUTH.signOut().then(function(){changeSession();saveSession(null);});',
    }
    for needle,branch in hooks.items():
        source=_once(source,needle,needle+'\n    '+branch)
    return source


def patch_pwa(source):
    source=_once(source,"window.addEventListener('load',function(){navigator.serviceWorker.register", "function registerSharedPwa(){navigator.serviceWorker.register")
    return _once(source,"}).catch(function(){});});", "}).catch(function(){});}\n  if(document.readyState==='complete')registerSharedPwa();else window.addEventListener('load',registerSharedPwa,{once:true});")


def patch_index(source,versions=None,bootstrap_digest=None):
    pattern=re.compile(r'<script src="(?P<src>(?:config\.js|js/[a-z0-9-]+\.js)(?:\?v=[a-f0-9]+)?)"></script>')
    matches=list(pattern.finditer(source))
    if tuple(m.group('src').split('?')[0] for m in matches)!=SCRIPT_FILES:
        raise ValueError('IntMed shared-account adapter: script loading contract changed')
    versions=versions or {}
    paths=[m.group('src').split('?')[0]+'?v='+versions[m.group('src').split('?')[0]] if m.group('src').split('?')[0] in versions else m.group('src') for m in matches]
    script_list=json.dumps(paths,separators=(',',':'))
    bootstrap='/js/intmed-shared-session.mjs'+('?v='+bootstrap_digest if bootstrap_digest else '')
    replacement='<script type="application/json" id="intmed-shared-scripts">'+script_list+'</script>\n<script type="module" src="'+bootstrap+'"></script>'
    result=source
    for match in reversed(matches):
        result=result[:match.start()]+(replacement if match is matches[0] else '')+result[match.end():]
    # The hosted entry never flashes a second password form before SSO resolves.
    result=_once(result,'<div class="login-gate" id="loginGate" dir="rtl" lang="fa">','<section class="login-gate" id="intmed-shared-status" dir="rtl" role="status"><div class="login-card"><h1>ورود مشترک به IntMed</h1><p>در حال بررسی حساب سایت و مجوز آموزشی…</p><a href="/pages/account.html?next=%2Fintmed%2F">ورود یا ساخت حساب مشترک</a></div></section><div class="login-gate" id="loginGate" dir="rtl" lang="fa" style="display:none">')
    return result


def expected_adapted_files(source_root):
    docs=Path(source_root)/'docs'
    originals={name:(docs/name).read_text(encoding='utf-8') for name in ADAPTED_FILES}
    originals['js/intmed-backend.js']=patch_backend(originals['js/intmed-backend.js'])
    originals['js/intmed-content-review.js']=_once(originals['js/intmed-content-review.js'],'  function api(payload,retried){','  function api(payload,retried){\n    if(global.INTMED_SHARED_AUTH)return global.INTMED_SHARED_AUTH.request("/functions/v1/intmed-content-review",{method:"POST",body:JSON.stringify(payload||{})});')
    originals['js/intmed-support.js']=_once(originals['js/intmed-support.js'],' function call(path,method,body){',' function call(path,method,body){if(window.INTMED_SHARED_AUTH)return window.INTMED_SHARED_AUTH.request(path,{method:method||"GET",body:body?JSON.stringify(body):undefined});')
    originals['js/intmed-login.js']=_once(originals['js/intmed-login.js'],'  function enforceSessionAge(){','  function enforceSessionAge(){\n    if(window.INTMED_SHARED_AUTH)return window.INTMED_SHARED_AUTH.enforceSessionAge();')
    originals['js/intmed-pwa.js']=patch_pwa(originals['js/intmed-pwa.js'])
    versions={name:hashlib.sha256(text.encode('utf-8')).hexdigest()[:16] for name,text in originals.items() if name.endswith('.js')}
    bootstrap_file=Path(__file__).resolve().parents[1]/'js/intmed-shared-session.mjs'
    bootstrap_digest=hashlib.sha256(bootstrap_file.read_bytes()).hexdigest()[:16]
    originals['index.html']=patch_index(originals['index.html'],versions,bootstrap_digest)
    return {name:text.encode('utf-8') for name,text in originals.items()}


def adapt_intmed(source_root,target_root):
    target=Path(target_root)
    expected=expected_adapted_files(source_root)
    for name,payload in expected.items():
        path=target/name
        if not path.is_file() or path.is_symlink():
            raise ValueError('IntMed shared-account adapter: missing copied public file '+name)
        path.write_bytes(payload)
    return {name:hashlib.sha256(payload).hexdigest() for name,payload in expected.items()}
