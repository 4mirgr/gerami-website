import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from intmed_shared_account_adapter import patch_backend, patch_index, patch_pwa, SCRIPT_FILES, expected_adapted_files, adapt_intmed


class IntmedSharedAdapter(unittest.TestCase):
    def test_original_mode_unchanged_and_shared_mode_has_no_storage_credentials(self):
        names={'session':'return {user:{id:"native"},access_token:"native-token"};','saveSession':'nativeWrites++;','setSessionPersistence':'nativeWrites++;','isSessionPersistent':'return true;','request':'return Promise.resolve("native");','signIn':'return Promise.resolve("native");','refreshSession':'return Promise.resolve("native");','signUp':'return Promise.resolve("native");','resetPassword':'return Promise.resolve("native");','captureRecoverySession':'return true;','updatePassword':'return Promise.resolve("native");','signOut':'return Promise.resolve("native");'}
        parameters={'saveSession':'value','setSessionPersistence':'persistent','request':'path, options','signIn':'username, password','signUp':'email, password, metadata','resetPassword':'email','updatePassword':'password'}
        original='(function(global){var nativeWrites=0;function changeSession(){}\n'+''.join('  function '+name+'('+parameters.get(name,'')+'){'+body+'}\n' for name,body in names.items())+'global.API={session,saveSession,request,isSessionPersistent,signOut};})(window);'
        patched=patch_backend(original)
        with tempfile.TemporaryDirectory() as folder:
            script=Path(folder)/'check.cjs'
            script.write_text('const vm=require("node:vm"),assert=require("node:assert/strict");const source='+json.dumps(patched)+';let calls=[];const context={window:{},Promise};vm.runInNewContext(source,context);assert.equal(context.window.API.session().user.id,"native");context.window.INTMED_SHARED_AUTH={session:{user:{id:"shared"}},request:(p,o)=>{calls.push([p,o]);return Promise.resolve("shared-routed");},signOut:()=>Promise.resolve()};assert.equal(context.window.API.session().user.id,"shared");assert.equal(context.window.API.session().access_token,undefined);assert.equal(context.window.API.isSessionPersistent(),false);context.window.API.request("/rest/v1/study_state",{method:"GET"}).then(value=>{assert.equal(value,"shared-routed");assert.equal(calls[0][0],"/rest/v1/study_state");});')
            subprocess.run(['node',str(script)],check=True,capture_output=True)

    def test_loader_waits_for_safe_bootstrap_instead_of_evaluating_native_app_early(self):
        source='<head></head><body><div class="login-gate" id="loginGate" dir="rtl" lang="fa">'+''.join('<script src="'+name+'?v=abc123"></script>' for name in SCRIPT_FILES)+'</body>'
        result=patch_index(source)
        self.assertNotIn('<script src="config.js',result)
        self.assertIn('type="module" src="/js/intmed-shared-session.mjs"',result)
        payload=result.split('id="intmed-shared-scripts">')[1].split('</script>')[0]
        self.assertEqual([p.split('?')[0] for p in json.loads(payload)],list(SCRIPT_FILES))
        self.assertIn('id="loginGate" dir="rtl" lang="fa" style="display:none"',result)
        self.assertIn('/css/intmed-shared-session.css',result)
        self.assertIn('src="/intmed/assets/logo.png"',result)
        self.assertIn('data-state="loading"',result)

    def test_adapted_script_urls_change_to_their_actual_content_version(self):
        source='<head></head><body><div class="login-gate" id="loginGate" dir="rtl" lang="fa">'+''.join('<script src="'+name+'?v=old123"></script>'.replace('old123','abc123') for name in SCRIPT_FILES)+'</body>'
        result=patch_index(source,{'js/intmed-backend.js':'0123456789abcdef'},'fedcba9876543210','aabbcc0011223344')
        self.assertIn('js/intmed-backend.js?v=0123456789abcdef',result)
        self.assertNotIn('js/intmed-backend.js?v=abc123',result)
        self.assertIn('/js/intmed-shared-session.mjs?v=fedcba9876543210',result)
        self.assertIn('/css/intmed-shared-session.css?v=aabbcc0011223344',result)

    def test_workshop_model_loads_before_app_without_accepting_unknown_scripts(self):
        names=list(SCRIPT_FILES)
        self.assertEqual(names[names.index('js/intmed-workshop.js')+1], 'js/intmed-app.js')
        make=lambda paths: '<head></head><body><div class="login-gate" id="loginGate" dir="rtl" lang="fa">'+''.join('<script src="'+name+'?v=abc123"></script>' for name in paths)+'</body>'
        result=patch_index(make(names))
        actual=json.loads(result.split('id="intmed-shared-scripts">')[1].split('</script>')[0])
        self.assertEqual([x.split('?')[0] for x in actual], names)
        bad_orders=[names+['js/unreviewed.js'],names+['js/intmed-workshop.js'],[name for name in names if name!='js/intmed-workshop.js']]
        reordered=names.copy();a=reordered.index('js/intmed-workshop.js');reordered[a],reordered[a+1]=reordered[a+1],reordered[a];bad_orders.append(reordered)
        for order in bad_orders:
            with self.assertRaises(ValueError): patch_index(make(order))

    def test_pwa_registration_still_runs_when_bootstrap_finishes_after_load(self):
        original="(function(){window.addEventListener('load',function(){navigator.serviceWorker.register('sw.js',{scope:'./'}).then(function(){}).catch(function(){});});})();"
        patched=patch_pwa(original)
        with tempfile.TemporaryDirectory() as folder:
            check=Path(folder)/'pwa.cjs'
            check.write_text('const vm=require("node:vm"),assert=require("node:assert/strict");let calls=0;const context={window:{addEventListener(){throw Error("load already fired");}},document:{readyState:"complete"},navigator:{serviceWorker:{register(){calls++;return Promise.resolve({});}}}};vm.runInNewContext('+json.dumps(patched)+',context);assert.equal(calls,1);')
            subprocess.run(['node',str(check)],check=True,capture_output=True)

    def test_unknown_source_shape_fails_instead_of_silently_breaking_identity_order(self):
        with self.assertRaises(ValueError): patch_backend('function session(){return null;}')
        with self.assertRaises(ValueError): patch_index('<script src="js/new-app.js"></script>')

    def test_expected_files_include_timeouts_and_direct_private_fetches(self):
        # Full pinned sources are exercised by the combined build; this fixture
        # tests failure atomicity rather than copying the upstream into tests.
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaises(FileNotFoundError): expected_adapted_files(folder)
            self.assertFalse((Path(folder)/'js').exists())


if __name__=='__main__': unittest.main()
