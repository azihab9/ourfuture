(() => {
  "use strict";
  const $ = (selector, root=document) => root.querySelector(selector);
  const money = value => new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(Number(value)||0);
  const today = new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Jakarta"});
  let db = null, currentUser = null, householdId = null, isHomeOnlyUser = false, accounts = [], transactions = [], transfers = [], goals = [], goalContributions = [], memberNames = {}, currentView = "overview", editingTransactionId = null, editingTransferId = null, confirmResolver = null;

  const authScreen=$("#authScreen"), appShell=$("#appShell"), authMessage=$("#authMessage");
  const say = (message, error=false) => { authMessage.textContent=message; authMessage.style.color=error?"#ffb7a6":"#9bb2a3"; };
  const toast = message => { const el=$("#toast"); el.textContent=message; el.classList.add("show"); clearTimeout(toast.timer); toast.timer=setTimeout(()=>el.classList.remove("show"),2800); };
  const esc = value => String(value??"").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));


  function confirmAction(title,message,confirmText="Ya, Hapus"){
    $("#confirmTitle").textContent=title;
    $("#confirmMessage").textContent=message;
    $("#confirmAccept").textContent=confirmText;
    $("#confirmModalBackdrop").hidden=false;
    return new Promise(resolve=>{confirmResolver=resolve;});
  }
  function resolveConfirm(value){
    $("#confirmModalBackdrop").hidden=true;
    if(confirmResolver){confirmResolver(value);confirmResolver=null;}
  }
  function configReady(){
    const c=window.OURFUTURE_CONFIG;
    return c && c.SUPABASE_URL.startsWith("https://") && !c.SUPABASE_URL.includes("YOUR_") && c.SUPABASE_ANON_KEY && !c.SUPABASE_ANON_KEY.includes("YOUR_");
  }
  function init(){
    $("#todayLabel").textContent=new Intl.DateTimeFormat("id-ID",{weekday:"short",day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Jakarta"}).format(new Date());
    $("#txDate").value=today;
    $("#loginForm").addEventListener("submit",login);
    $("#logoutButton").addEventListener("click",logout);
    $("#mobileLogoutButton").addEventListener("click",logout);
    $("#quickAdd").addEventListener("click",openTransactionModal);
    $("#modalClose").addEventListener("click",closeTransactionModal);
    $("#modalBackdrop").addEventListener("click",e=>{if(e.target.id==="modalBackdrop")closeTransactionModal();});
    $("#transactionForm").addEventListener("submit",saveTransaction);
    $("#transferForm").addEventListener("submit",saveTransfer);
    $("#transferModalClose").addEventListener("click",closeTransferModal);
    $("#transferModalBackdrop").addEventListener("click",e=>{if(e.target.id==="transferModalBackdrop")closeTransferModal();});
    $("#confirmCancel").addEventListener("click",()=>resolveConfirm(false));
    $("#confirmAccept").addEventListener("click",()=>resolveConfirm(true));
    $("#confirmModalBackdrop").addEventListener("click",e=>{if(e.target.id==="confirmModalBackdrop")resolveConfirm(false);});
    $("#accountForm").addEventListener("submit",saveAccount);
    $("#accountModalClose").addEventListener("click",closeAccountModal);
    $("#accountModalBackdrop").addEventListener("click",e=>{if(e.target.id==="accountModalBackdrop")closeAccountModal();});
    $("#mobileMenu").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
    document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.view)));
    document.querySelectorAll('input[name="txType"]').forEach(x=>x.addEventListener("change",loadCategories));
    if(!configReady()){say("Konfigurasi Supabase belum diisi. Lengkapi assets/js/config.js terlebih dahulu.",true);$("#loginButton").disabled=true;return;}
    db=window.supabase.createClient(window.OURFUTURE_CONFIG.SUPABASE_URL,window.OURFUTURE_CONFIG.SUPABASE_ANON_KEY);
    db.auth.getSession().then(({data,error})=>{if(error)throw error;if(data.session)boot(data.session.user);}).catch(e=>say("Gagal memeriksa sesi: "+e.message,true));
    db.auth.onAuthStateChange((event,session)=>{if(event==="SIGNED_IN"&&session)boot(session.user);if(event==="SIGNED_OUT")showAuth();});
  }
  async function login(e){
    e.preventDefault(); if(!db)return;
    const button=$("#loginButton");button.disabled=true;button.textContent="Memproses…";say("Menghubungkan ke OurFuture…");
    try{
      const {error}=await db.auth.signInWithPassword({email:$("#email").value.trim(),password:$("#password").value});
      if(error)throw error;
    }catch(err){say("Login gagal: "+err.message,true);}
    finally{button.disabled=false;button.textContent="Masuk ke OurFuture";}
  }
  async function logout(){await db.auth.signOut();}
  function showAuth(){currentUser=null;householdId=null;isHomeOnlyUser=false;appShell.hidden=true;authScreen.hidden=false;}
  async function boot(user){
    currentUser=user;authScreen.hidden=true;appShell.hidden=false;
    $("#profileEmail").textContent=user.email||"Signed in";$("#profileName").textContent=user.user_metadata?.full_name||"OurFuture member";$("#avatar").textContent=(user.email||"O").slice(0,1).toUpperCase();
    try{
      const {data,error}=await db.from("household_members").select("household_id,role").eq("user_id",user.id).limit(1).maybeSingle();
      if(error)throw error;if(!data){renderSetupNeeded();return;}
      householdId=data.household_id;
      // Both household members can access the full workspace; Wedding Fund totals are personalized below.
      isHomeOnlyUser=false;
      await Promise.all([loadAccounts(),loadTransactions(),loadMemberNames(),loadTransfers(),loadGoals()]);
      const allowedViews=["overview","accounts","transactions","transfers","goals","home","reports","budget","networth"];
      const savedView=location.hash.replace(/^#/,"");
      navigate(allowedViews.includes(savedView)?savedView:"overview");
    }catch(err){$("#pageContent").innerHTML='<div class="panel"><h2>Belum dapat memuat workspace</h2><p class="muted">'+esc(err.message)+'</p><p class="muted">Periksa apakah workspace dan keanggotaan sudah dibuat, serta kebijakan RLS aktif.</p></div>';}
  }
  function renderSetupNeeded(){
    $("#pageContent").innerHTML='<div class="panel"><div class="kicker">WORKSPACE SETUP</div><h1 class="section-title">Workspace belum ditemukan</h1><p class="section-desc">Akun sudah login, tetapi belum terhubung ke household OurFuture. Selesaikan pembuatan household dan membership di Supabase.</p></div>';
  }
  async function loadAccounts(){
    const {data,error}=await db.from("account_balances").select("*").eq("household_id",householdId);
    if(error)throw error;accounts=data||[];
  }
  async function loadTransactions(){
    const {data,error}=await db.from("transactions").select("id,account_id,transaction_type,amount,description,transaction_date,created_at,created_by,accounts(account_name,bank_name)").eq("household_id",householdId).order("transaction_date",{ascending:false}).limit(30);
    if(error)throw error;transactions=data||[];
  }
  async function loadTransfers(){
    const {data,error}=await db.from("transfers").select("id,from_account_id,to_account_id,amount,description,transfer_date,created_by").eq("household_id",householdId).order("transfer_date",{ascending:false}).limit(50);
    if(error)throw error;transfers=data||[];
  }
  async function loadMemberNames(){
    const {data,error}=await db.from("household_members").select("user_id,display_name").eq("household_id",householdId);
    if(error)throw error;
    memberNames=Object.fromEntries((data||[]).map(m=>[m.user_id,m.display_name||"Anggota"]));
  }
  function navigate(view){
    currentView=view;$("#sidebar").classList.remove("open");
    document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
    const paint=()=>{
      document.body.dataset.view=view;
      const titles={overview:"Overview",accounts:"Accounts",transactions:"Transactions",transfers:"Transfers",goals:"Wedding fund",home:"Home installment"};
      $("#pageLabel").textContent=titles[view]||"Overview";
      if(view==="overview")renderOverview();else if(view==="accounts")renderAccounts();else if(view==="transactions")renderTransactions();else if(view==="transfers")renderTransfers();else if(view==="goals")renderGoals();else if(view==="home")renderHome();else if(view==="reports")renderMonthlyReport();else if(view==="budget")renderMonthlyBudget();else if(view==="networth")renderNetWorth();
    };
    if(location.hash!=="#"+view)history.replaceState(null,"","#"+view);
    if(document.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches){
      document.startViewTransition(paint);
    }else paint();
  }
  function renderOverview(){
    const total = accounts.reduce((s,a)=>s+Number(a.current_balance||0),0);
    const income=transactions.filter(t=>t.transaction_type==="income").reduce((s,t)=>s+Number(t.amount),0);
    const expense=transactions.filter(t=>t.transaction_type==="expense").reduce((s,t)=>s+Number(t.amount),0);
    const accountHtml=accounts.length?accounts.slice(0,5).map(a=>'<div class="account-row"><div class="bank-icon">'+esc((a.bank_name||"OF").slice(0,2).toUpperCase())+'</div><div class="account-info"><b>'+esc(a.account_name)+'</b><small>'+esc(a.bank_name)+' · '+(a.visibility==="shared"?"Bersama":"Pribadi")+'</small></div><div class="account-balance">'+money(a.current_balance)+'</div></div>').join(""):'<div class="empty-state"><div><div class="empty-icon">▤</div>Belum ada rekening.<br>Tambahkan rekening pertama untuk memulai.</div></div>';
    $("#pageContent").innerHTML='<div class="welcome"><div><div class="kicker">YOUR FINANCIAL SPACE</div><h1>Good things are built <span style="color:#78965a">together.</span></h1><p>Selangkah demi selangkah, menuju rencana yang kalian impikan.</p></div><button class="btn btn-dark" id="overviewAdd">＋ Add transaction</button></div><div class="metric-grid"><article class="metric highlight"><span class="metric-label">Saldo yang dapat kamu akses</span><strong>'+money(total)+'</strong><small>Gabungan akun yang terlihat olehmu</small></article><article class="metric"><span class="metric-label">Total pemasukan tercatat</span><strong>'+money(income)+'</strong><small>30 transaksi terakhir</small></article><article class="metric"><span class="metric-label">Total pengeluaran tercatat</span><strong>'+money(expense)+'</strong><small>30 transaksi terakhir</small></article><article class="metric"><span class="metric-label">Rekening aktif</span><strong>'+accounts.length+'</strong><small>Privat dan bersama</small></article></div><div class="content-grid"><section class="panel"><div class="panel-head"><div><h2>Accounts</h2><div class="panel-sub">Rekening yang dapat kamu akses</div></div><button class="text-link" id="allAccounts">Lihat semua ↗</button></div><div class="account-list">'+accountHtml+'</div></section><section class="panel"><div class="panel-head"><div><h2>Recent transactions</h2><div class="panel-sub">Aktivitas keuangan terbaru</div></div><button class="text-link" id="allTransactions">Semua ↗</button></div>'+transactionRows(transactions.slice(0,5))+'</section></div>';
    $("#overviewAdd").onclick=openTransactionModal;$("#allAccounts").onclick=()=>navigate("accounts");$("#allTransactions").onclick=()=>navigate("transactions");
  }
  function transactionRows(rows,withActions=false){
    if(!rows.length)return '<div class="empty-state"><div><div class="empty-icon">↕</div>Belum ada transaksi.<br>Catat pemasukan atau pengeluaran pertamamu.</div></div>';
    return '<div class="transaction-list">'+rows.map(t=>'<div class="transaction-row"><div class="transaction-symbol '+(t.transaction_type==="expense"?"expense":"")+'">'+(t.transaction_type==="income"?"↙":"↗")+'</div><div class="transaction-details"><b>'+esc(t.description|| (t.transaction_type==="income"?"Pemasukan":"Pengeluaran"))+'</b><small>'+esc(t.accounts?.account_name||"Rekening")+' · '+esc(t.transaction_date)+' · Dibuat oleh '+esc(memberNames[t.created_by]||"Anggota")+'</small></div><div class="transaction-amount '+(t.transaction_type==="income"?"positive":"negative")+'">'+(t.transaction_type==="income"?"+":"−")+money(t.amount)+'</div>'+(withActions&&t.created_by===currentUser.id?'<div class="row-actions"><button class="text-link" data-edit-transaction="'+t.id+'">Edit</button><button class="text-link danger-link" data-delete-transaction="'+t.id+'">Hapus</button></div>':'')+'</div>').join("")+'</div>';
  }
  function renderAccounts(){
    const rows=accounts.length?'<div class="table-wrap"><table class="data-table"><thead><tr><th>REKENING</th><th>BANK / WALLET</th><th>VISIBILITAS</th><th>SALDO</th></tr></thead><tbody>'+accounts.map(a=>'<tr><td><b>'+esc(a.account_name)+'</b></td><td>'+esc(a.bank_name)+'</td><td><span class="pill">'+(a.visibility==="shared"?"Bersama":"Pribadi")+'</span></td><td><b>'+money(a.current_balance)+'</b></td></tr>').join("")+'</tbody></table></div>':'<div class="empty-state"><div><div class="empty-icon">▤</div>Belum ada rekening terdaftar.<br>Tambahkan rekening pertama untuk memulai.</div></div>';
    $("#pageContent").innerHTML='<div class="panel-head"><div><div class="kicker">YOUR MONEY, ORGANIZED</div><h1 class="section-title">Accounts</h1><p class="section-desc">Pantau rekening pribadi dan rekening bersama dalam satu ruang.</p></div><button class="btn btn-dark btn-small" id="addAccountButton">＋ Tambah rekening</button></div><section class="panel">'+rows+'</section>';
    $("#addAccountButton").onclick=openAccountModal;
  }
  function openAccountModal(){
    $("#accountForm").reset();$("#openingBalance").value="0";$("#accountVisibility").value="private";
    $("#accountModalBackdrop").hidden=false;
  }
  function closeAccountModal(){$("#accountModalBackdrop").hidden=true;}
  async function saveAccount(e){
    e.preventDefault();const button=$("#saveAccount");button.disabled=true;button.textContent="Menyimpan…";
    try{
      const {data:authData,error:authError}=await db.auth.getUser();
      if(authError)throw authError;
      const authUser=authData.user;
      if(!authUser)throw new Error("Sesi login tidak ditemukan. Silakan login ulang.");
      const {data:membership,error:membershipError}=await db
        .from("household_members")
        .select("household_id,role")
        .eq("user_id",authUser.id)
        .limit(1)
        .maybeSingle();
      if(membershipError)throw new Error("Gagal memeriksa household: "+membershipError.message);
      if(!membership?.household_id)throw new Error("Akun ini belum memiliki household aktif di household_members.");
      householdId=membership.household_id;
      currentUser=authUser;
      const visibility=$("#accountVisibility").value;
      const openingBalance=Number($("#openingBalance").value);
      if(!Number.isFinite(openingBalance)||openingBalance<0)throw new Error("Saldo awal tidak valid.");
      const payload={
        household_id:membership.household_id,
        account_name:$("#accountName").value.trim(),
        bank_name:$("#bankName").value.trim(),
        account_type:$("#accountType").value,
        owner_user_id:visibility==="private"?currentUser.id:null,
        visibility,
        opening_balance:openingBalance,
        is_active:true
      };
      if(!payload.account_name||!payload.bank_name)throw new Error("Nama rekening dan bank wajib diisi.");
      const {error}=await db.from("accounts").insert(payload);
      if(error){
        const diagnostic=[
          "GAGAL MENAMBAHKAN REKENING",
          "Error: "+(error.message||"-"),
          "Code: "+(error.code||"-"),
          "Details: "+(error.details||"-"),
          "Hint: "+(error.hint||"-"),
          "Auth user ID: "+(authUser?.id||"NULL"),
          "App user ID: "+(currentUser?.id||"NULL"),
          "Household ID: "+(householdId||"NULL"),
          "Visibility: "+visibility,
          "Owner user ID payload: "+(payload.owner_user_id||"NULL"),
          "ID user cocok: "+String(!!authUser&&authUser.id===currentUser?.id)
        ].join("\\n");
        console.error("OurFuture account insert diagnostic",diagnostic,error);
        const panel=$("#accountDiagnostic");
        if(panel){panel.hidden=false;panel.textContent=diagnostic;}
        throw new Error((error.message||"Insert gagal")+" (detail diagnostik tampil di form).");
      }
      closeAccountModal();await loadAccounts();navigate("accounts");toast("Rekening berhasil ditambahkan.");
    }catch(err){toast("Gagal menambahkan rekening: "+err.message);}
    finally{button.disabled=false;button.textContent="Simpan rekening";}
  }
  function renderTransactions(){
    $("#pageContent").innerHTML='<div class="kicker">EVERY MOVE MATTERS</div><h1 class="section-title">Transactions</h1><p class="section-desc">Catatan pemasukan dan pengeluaran dari rekening yang dapat kamu akses.</p><section class="panel"><div class="panel-head"><div><h2>Riwayat transaksi</h2><div class="panel-sub">30 transaksi terbaru</div></div><button class="btn btn-dark btn-small" id="txAdd">＋ Tambah</button></div>'+transactionRows(transactions,true)+'</section>';
    $("#txAdd").onclick=openTransactionModal;
    $("#pageContent").querySelectorAll("[data-edit-transaction]").forEach(b=>b.onclick=()=>editTransaction(b.dataset.editTransaction));
    $("#pageContent").querySelectorAll("[data-delete-transaction]").forEach(b=>b.onclick=()=>deleteTransaction(b.dataset.deleteTransaction));
  }
  function renderTransfers(){
    const accountName=id=>{const a=accounts.find(x=>x.account_id===id);return a? a.account_name : "Rekening pribadi";};
    const rows=transfers.length?'<div class="transaction-list">'+transfers.map(t=>'<div class="transaction-row"><div class="transaction-symbol">⇄</div><div class="transaction-details"><b>'+esc(t.description||"Transfer antar-rekening")+'</b><small>'+esc(accountName(t.from_account_id))+' → '+esc(accountName(t.to_account_id))+' · '+esc(t.transfer_date)+' · Dibuat oleh '+esc(memberNames[t.created_by]||"Anggota")+'</small></div><div class="transaction-amount">'+money(t.amount)+'</div>'+(t.created_by===currentUser.id?'<div class="row-actions"><button class="text-link" data-edit-transfer="'+t.id+'">Edit</button><button class="text-link danger-link" data-delete-transfer="'+t.id+'">Hapus</button></div>':'')+'</div>').join("")+'</div>':'<div class="empty-state"><div><div class="empty-icon">⇄</div>Belum ada transfer.<br>Catat pemindahan uang antar-rekening di sini.</div></div>';
    $("#pageContent").innerHTML='<div class="kicker">MOVE MONEY, NOT EXPENSES</div><h1 class="section-title">Transfers</h1><p class="section-desc">Pindahkan saldo antar-rekening tanpa dihitung sebagai pemasukan atau pengeluaran.</p><section class="panel"><div class="panel-head"><div><h2>Riwayat transfer</h2><div class="panel-sub">50 transfer terbaru</div></div><button class="btn btn-dark btn-small" id="transferAdd">＋ Transfer</button></div>'+rows+'</section>';
    $("#transferAdd").onclick=openTransferModal;
    $("#pageContent").querySelectorAll("[data-edit-transfer]").forEach(b=>b.onclick=()=>editTransfer(b.dataset.editTransfer));
    $("#pageContent").querySelectorAll("[data-delete-transfer]").forEach(b=>b.onclick=()=>deleteTransfer(b.dataset.deleteTransfer));
  }
  async function editTransfer(id){
    const t=transfers.find(x=>x.id===id);if(!t||t.created_by!==currentUser.id)return;
    const opts=accounts.map(a=>'<option value="'+a.account_id+'">'+esc(a.account_name)+' · '+esc(a.bank_name)+'</option>').join("");
    $("#transferFrom").innerHTML=opts;$("#transferTo").innerHTML=opts;$("#transferFrom").value=t.from_account_id;$("#transferTo").value=t.to_account_id;
    $("#transferAmount").value=t.amount;$("#transferDescription").value=t.description||"";$("#transferDate").value=t.transfer_date;
    editingTransferId=id;$("#transferModalTitle").textContent="Edit transfer";$("#saveTransfer").textContent="Simpan perubahan";$("#transferModalBackdrop").hidden=false;
  }
  async function deleteTransfer(id){
    const t=transfers.find(x=>x.id===id);if(!t||t.created_by!==currentUser.id)return;
    if(!await confirmAction("Hapus transfer?","Transfer ini akan dihapus permanen dan saldo kedua rekening akan dihitung ulang."))return;
    const {error}=await db.from("transfers").delete().eq("id",id);
    if(error){toast("Gagal menghapus transfer: "+error.message);return;}
    await Promise.all([loadAccounts(),loadTransfers()]);navigate("transfers");toast("Transfer dihapus.");
  }
  function openTransferModal(){
    editingTransferId=null;$("#transferModalTitle").textContent="Transfer antar-rekening";$("#saveTransfer").textContent="Simpan transfer";
    if(accounts.length<2){toast("Minimal perlu dua rekening yang dapat kamu akses.");return;}
    const options=accounts.map(a=>'<option value="'+a.account_id+'">'+esc(a.account_name)+' · '+esc(a.bank_name)+'</option>').join("");
    $("#transferFrom").innerHTML=options;$("#transferTo").innerHTML=options;
    if(accounts.length>1)$("#transferTo").selectedIndex=1;
    $("#transferAmount").value="";$("#transferDescription").value="";$("#transferDate").value=today;
    $("#transferModalBackdrop").hidden=false;
  }
  function closeTransferModal(){$("#transferModalBackdrop").hidden=true;editingTransferId=null;$("#transferModalTitle").textContent="Transfer antar-rekening";$("#saveTransfer").textContent="Simpan transfer";}
  async function saveTransfer(e){
    e.preventDefault();const button=$("#saveTransfer");button.disabled=true;button.textContent="Memproses…";
    try{
      const from=$("#transferFrom").value,to=$("#transferTo").value,amount=Number($("#transferAmount").value);
      if(!from||!to||from===to)throw new Error("Pilih dua rekening yang berbeda.");
      if(!Number.isFinite(amount)||amount<=0)throw new Error("Nominal transfer harus lebih dari nol.");
      const payload={household_id:householdId,from_account_id:from,to_account_id:to,amount,description:$("#transferDescription").value.trim()||null,transfer_date:$("#transferDate").value,created_by:currentUser.id};
      const result=editingTransferId?await db.from("transfers").update({household_id:payload.household_id,from_account_id:payload.from_account_id,to_account_id:payload.to_account_id,amount:payload.amount,description:payload.description,transfer_date:payload.transfer_date}).eq("id",editingTransferId).eq("created_by",currentUser.id):await db.from("transfers").insert(payload);
      if(result.error)throw result.error;
      closeTransferModal();await Promise.all([loadAccounts(),loadTransfers()]);navigate("transfers");toast("Transfer berhasil disimpan.");
    }catch(err){toast("Gagal menyimpan transfer: "+err.message);}
    finally{button.disabled=false;button.textContent="Simpan transfer";}
  }
  async function loadGoals(){
    const {data,error}=await db.from("financial_goals").select("id,household_id,name,target_amount,target_date,visibility,owner_user_id,status,created_by,created_at").eq("household_id",householdId).order("created_at",{ascending:false});
    if(error)throw error;goals=data||[];
    const ids=goals.map(g=>g.id);
    if(!ids.length){goalContributions=[];return;}
    const result=await db.from("goal_contributions").select("id,goal_id,amount,contribution_date,note,created_by,created_at").in("goal_id",ids).order("contribution_date",{ascending:false});
    if(result.error)throw result.error;goalContributions=result.data||[];
  }

  async function loadGoldAsset(){
    const {data,error}=await db.from("gold_assets").select("id,grams,buyback_price_per_gram,price_updated_at,updated_at").eq("household_id",householdId).maybeSingle();
    if(error)throw error;
    if(data)return data;
    const {data:created,error:createError}=await db.from("gold_assets").insert({household_id:householdId,grams:6.0863,buyback_price_per_gram:0,updated_by:currentUser.id}).select("id,grams,buyback_price_per_gram,price_updated_at,updated_at").single();
    if(createError)throw createError;
    return created;
  }
  async function saveGoldAsset(e){
    e.preventDefault();
    const form=e.currentTarget,button=form.querySelector('button[type="submit"]');
    const grams=Number(form.elements.grams.value),price=Number(form.elements.buyback_price_per_gram.value);
    if(!Number.isFinite(grams)||grams<0||!Number.isFinite(price)||price<0){toast("Gram dan harga buyback harus berupa angka valid.");return;}
    button.disabled=true;button.textContent="Menyimpan…";
    try{
      const payload={household_id:householdId,grams,buyback_price_per_gram:price,price_updated_at:price>0?new Date().toISOString():null,updated_by:currentUser.id,updated_at:new Date().toISOString()};
      const {error}=await db.from("gold_assets").upsert(payload,{onConflict:"household_id"});
      if(error)throw error;
      toast("Saldo emas berhasil diperbarui.");await renderGoals();
    }catch(err){toast("Gagal menyimpan saldo emas: "+err.message);}
    finally{button.disabled=false;button.textContent="Simpan saldo emas";}
  }
  async function renderGoals(){
    $("#pageContent").innerHTML='<div class="kicker">THE DREAM WE ARE BUILDING</div><h1 class="section-title">Wedding fund</h1><p class="section-desc">Mengambil saldo otomatis dari akun Tabungan Bersama.</p><div class="report-loading panel">Memuat saldo Tabungan Bersama…</div>';
    try{
      const weddingAccount=accounts.find(a=>a.visibility==="shared"&&String(a.account_name||"").trim().toLocaleLowerCase("id-ID")==="tabungan bersama");
      if(!weddingAccount)throw new Error('Akun "Tabungan Bersama" tidak ditemukan pada daftar rekening yang dapat diakses. Periksa nama dan visibilitas akun di menu Accounts.');
      const sharedBalance=Number(weddingAccount.current_balance||0);
      const isAzizul=currentUser?.id==="e14d721d-6df5-488b-9e73-a449628153de";
      const cimbAccounts=isAzizul?accounts.filter(a=>a.visibility==="private"&&(" "+String(a.account_name||"")+" "+String(a.bank_name||"")).toLocaleLowerCase("id-ID").includes("cimb")):[];
      if(isAzizul&&!cimbAccounts.length)throw new Error('Rekening CIMB pribadi Azizul tidak ditemukan pada daftar Accounts. Pastikan rekening CIMB tercatat sebagai rekening pribadi dan nama bank atau rekening memuat kata "CIMB".');
      const cimbBalance=cimbAccounts.reduce((sum,a)=>sum+Number(a.current_balance||0),0);
      const gold=await loadGoldAsset();
      const goldGrams=Number(gold.grams||0),goldPrice=Number(gold.buyback_price_per_gram||0),goldValue=goldGrams*goldPrice;
      const weddingBalance=sharedBalance+cimbBalance+goldValue;
      const weddingSource=isAzizul?'Tabungan Bersama + CIMB Azizul Hakim Batubara + Emas':'Tabungan Bersama + Emas';
      const sharedGoals=goals.filter(g=>g.visibility==="shared");
      const cards=goals.map(g=>{
        const isShared=g.visibility==="shared",items=goalContributions.filter(x=>x.goal_id===g.id);
        const saved=isShared?weddingBalance:items.reduce((sum,x)=>sum+Number(x.amount||0),0),target=Number(g.target_amount||0),pct=target?Math.min(100,saved/target*100):0;
        const date=g.target_date?new Date(g.target_date+"T00:00:00").toLocaleDateString("id-ID",{day:"numeric",month:"long",year:"numeric"}):"Belum ditentukan";
        const history=isShared?'<small>Saldo mengikuti '+esc(weddingSource)+'.</small>':(items.length?items.slice(0,4).map(x=>'<div><span>'+esc(x.note||"Kontribusi tabungan")+' <small>'+esc(x.contribution_date)+'</small></span><b>'+money(x.amount)+'</b></div>').join(""):'<small>Belum ada kontribusi tercatat.</small>');
        const action=isShared?'<span class="goal-source-label">Sumber: '+esc(weddingSource)+'</span>':'<button class="btn btn-dark btn-small goal-contribute" data-goal="'+g.id+'">＋ Tambah tabungan</button>';
        return '<article class="goal-card"><div class="goal-card-top"><div><div class="kicker">'+(isShared?"TARGET BERSAMA":"TARGET PRIBADI")+'</div><h2>'+esc(g.name)+'</h2><p>Target '+esc(date)+'</p></div><span class="goal-status">'+(g.status==="completed"?"Tercapai":g.status==="paused"?"Ditunda":"Aktif")+'</span></div><div class="goal-numbers"><strong>'+money(saved)+'</strong><span>dari '+money(target)+'</span></div><div class="goal-progress"><span style="width:'+pct.toFixed(1)+'%"></span></div><div class="goal-foot"><span>'+pct.toFixed(1)+'% terkumpul</span><span>Sisa '+money(Math.max(0,target-saved))+'</span></div>'+action+'<div class="goal-history">'+history+'</div></article>';
      }).join("");
      const totalTarget=goals.reduce((sum,g)=>sum+Number(g.target_amount||0),0);
      const totalSaved=sharedGoals.length?weddingBalance:goalContributions.reduce((sum,x)=>sum+Number(x.amount||0),0);
      const goldUpdated=gold.price_updated_at?new Date(gold.price_updated_at).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"}):"Belum diatur";
      $("#pageContent").innerHTML='<div class="kicker">THE DREAM WE ARE BUILDING</div><div class="goal-heading"><div><h1 class="section-title">Wedding fund</h1><p class="section-desc">Saldo dana pernikahan mengikuti '+esc(weddingSource)+'.</p></div><button class="btn btn-dark btn-small" id="newGoalBtn">＋ Buat target</button></div><form id="goalCreateForm" class="goal-form" hidden><label>Nama target<input name="name" maxlength="100" placeholder="Contoh: Dana pernikahan" required></label><label>Nominal target (Rp)<input name="target_amount" type="number" min="1" step="1" required></label><label>Tanggal target<input name="target_date" type="date"></label><label>Visibilitas<select name="visibility"><option value="shared">Bersama</option><option value="private">Pribadi</option></select></label><button class="btn btn-dark btn-small" type="submit">Simpan target</button></form><section class="panel gold-asset-panel"><div class="panel-head"><div><h2>Tabungan emas Tring</h2><div class="panel-sub">Nilai dihitung memakai harga buyback per gram</div></div><span class="pill">Aset bersama</span></div><div class="goal-summary"><div><span>Jumlah emas</span><strong>'+goldGrams.toLocaleString("id-ID",{minimumFractionDigits:4,maximumFractionDigits:4})+' gr</strong></div><div><span>Harga buyback / gram</span><strong>'+(goldPrice?money(goldPrice):"Belum diatur")+'</strong></div><div><span>Estimasi nilai emas</span><strong>'+money(goldValue)+'</strong></div></div><p class="panel-sub">Terakhir diperbarui: '+esc(goldUpdated)+'. Harga belum tersinkron otomatis dengan Tring; masukkan harga buyback resmi terbaru.</p><form id="goldAssetForm" class="goal-form"><label>Jumlah emas (gram)<input name="grams" type="number" min="0" step="0.0001" value="'+goldGrams+'" required></label><label>Harga buyback per gram (Rp)<input name="buyback_price_per_gram" type="number" min="0" step="1" value="'+(goldPrice||"")+'" placeholder="Masukkan harga Tring hari ini" required></label><button class="btn btn-dark btn-small" type="submit">Simpan saldo emas</button></form></section><div class="goal-summary"><div><span>Total target</span><strong>'+money(totalTarget)+'</strong></div><div><span>Total terkumpul</span><strong>'+money(totalSaved)+'</strong></div><div><span>Target aktif</span><strong>'+goals.filter(g=>g.status==="active").length+'</strong></div></div><div class="goal-grid">'+(cards||'<section class="panel goal-empty"><div class="empty-icon">✳</div><b>Belum ada target tabungan</b><p>Buat target pertama untuk mulai memantau dana pernikahan kalian.</p></section>')+'</div>';
      const goldForm=$("#goldAssetForm");if(goldForm)goldForm.onsubmit=saveGoldAsset;
      $("#newGoalBtn").onclick=()=>{const f=$("#goalCreateForm");f.hidden=!f.hidden;};
      $("#goalCreateForm").onsubmit=saveGoalForm;
      const contributionForm=$("#goalContributionForm");
      if(contributionForm)contributionForm.onsubmit=saveContributionForm;
      document.querySelectorAll(".goal-contribute").forEach(b=>b.onclick=()=>{
        const form=$("#goalContributionForm");
        if(!form){toast("Kontribusi target bersama otomatis mengikuti saldo Tabungan Bersama.");return;}
        form.elements.goal_id.value=b.dataset.goal;form.hidden=!form.hidden;
      });
    }catch(err){$("#pageContent").innerHTML='<div class="panel"><h2>Wedding Fund belum dapat dimuat</h2><p class="section-desc">'+esc(err.message)+'</p></div>';}
  }
  async function saveGoalForm(e){
    e.preventDefault();const f=e.currentTarget,fd=new FormData(f),visibility=fd.get("visibility"),amount=Number(fd.get("target_amount"));
    if(!Number.isFinite(amount)||amount<=0){toast("Nominal target tidak valid.");return;}
    await createGoal({name:String(fd.get("name")).trim(),target_amount:amount,target_date:fd.get("target_date")||null,visibility,owner_user_id:visibility==="private"?currentUser.id:null,status:"active"});
  }
  async function createGoal(payload){
    try{const {error}=await db.from("financial_goals").insert({...payload,household_id:householdId,created_by:currentUser.id});if(error)throw error;await loadGoals();renderGoals();toast("Target tabungan berhasil dibuat.");}
    catch(err){toast("Gagal membuat target: "+err.message);}
  }
  async function saveContributionForm(e){
    e.preventDefault();const f=e.currentTarget,fd=new FormData(f),amount=Number(fd.get("amount"));
    if(!Number.isFinite(amount)||amount<=0){toast("Nominal kontribusi tidak valid.");return;}
    await createContribution({goal_id:fd.get("goal_id"),amount,note:String(fd.get("note")||"").trim()||null,contribution_date:fd.get("contribution_date"),created_by:currentUser.id});
  }
  async function createContribution(payload){
    try{const {error}=await db.from("goal_contributions").insert(payload);if(error)throw error;await loadGoals();renderGoals();toast("Kontribusi berhasil dicatat.");}
    catch(err){toast("Gagal mencatat kontribusi: "+err.message);}
  }
  async function renderMonthlyReport(selectedMonth){
    const month=selectedMonth||new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Jakarta"}).slice(0,7);
    const [year,mon]=month.split("-").map(Number);
    const start=new Date(Date.UTC(year,mon-1,1)).toISOString().slice(0,10);
    const prevStart=new Date(Date.UTC(year,mon-2,1)).toISOString().slice(0,10);
    const end=new Date(Date.UTC(year,mon,1)).toISOString().slice(0,10);
    const label=new Date(year,mon-1,1).toLocaleDateString("id-ID",{month:"long",year:"numeric"});
    $("#pageContent").innerHTML='<div class="kicker">YOUR MONEY, IN PERSPECTIVE</div><div class="report-heading"><div><h1 class="section-title">Monthly Report</h1><p class="section-desc">Ringkasan arus kas dan perbandingan dengan bulan sebelumnya.</p></div><label class="report-period">Pilih bulan<input id="reportMonth" type="month" value="'+month+'"></label></div><div class="report-loading panel">Memuat laporan '+esc(label)+'…</div>';
    $("#reportMonth").onchange=e=>renderMonthlyReport(e.target.value);
    try{
      const {data,error}=await db.from("transactions").select("id,transaction_type,amount,transaction_date").eq("household_id",householdId).gte("transaction_date",prevStart).lt("transaction_date",end).order("transaction_date",{ascending:true});
      if(error)throw error;
      const rows=data||[],current=rows.filter(t=>t.transaction_date>=start&&t.transaction_date<end),previous=rows.filter(t=>t.transaction_date>=prevStart&&t.transaction_date<start);
      const sum=(arr,type)=>arr.filter(t=>t.transaction_type===type).reduce((n,t)=>n+Number(t.amount||0),0);
      const income=sum(current,"income"),expense=sum(current,"expense"),net=income-expense,prevIncome=sum(previous,"income"),prevExpense=sum(previous,"expense"),prevNet=prevIncome-prevExpense;
      const delta=(now,before)=>before===0?(now===0?"—":"Baru tercatat"):(now-before>0?"+":"")+((now-before)/Math.abs(before)*100).toFixed(1)+"%";
      const days=new Date(year,mon,0).getDate(),daily=Array.from({length:days},(_,i)=>({day:i+1,income:0,expense:0}));
      current.forEach(t=>{const d=Number(t.transaction_date.slice(8,10))-1;if(daily[d])daily[d][t.transaction_type]+=Number(t.amount||0);});
      const max=Math.max(1,...daily.flatMap(d=>[d.income,d.expense]));
      const bars=daily.map(d=>'<div class="report-day"><div class="report-bars"><i class="income-bar" style="height:'+(d.income?Math.max(2,d.income/max*100):0)+'%" title="Pemasukan '+money(d.income)+'"></i><i class="expense-bar" style="height:'+(d.expense?Math.max(2,d.expense/max*100):0)+'%" title="Pengeluaran '+money(d.expense)+'"></i></div><small>'+d.day+'</small></div>').join("");
      $("#pageContent").innerHTML='<div class="kicker">YOUR MONEY, IN PERSPECTIVE</div><div class="report-heading"><div><h1 class="section-title">Monthly Report</h1><p class="section-desc">Ringkasan arus kas dan perbandingan dengan bulan sebelumnya.</p></div><label class="report-period">Pilih bulan<input id="reportMonth" type="month" value="'+month+'"></label></div><div class="report-cards"><article class="report-card income-card"><span>Total pemasukan</span><strong>'+money(income)+'</strong><small>Perubahan: '+delta(income,prevIncome)+' dari bulan lalu</small></article><article class="report-card expense-card"><span>Total pengeluaran</span><strong>'+money(expense)+'</strong><small>Perubahan: '+delta(expense,prevExpense)+' dari bulan lalu</small></article><article class="report-card net-card"><span>Selisih bersih</span><strong>'+money(net)+'</strong><small>Bulan lalu: '+money(prevNet)+'</small></article></div><section class="panel report-chart"><div class="panel-head"><div><h2>Aktivitas harian</h2><div class="panel-sub">'+esc(label)+' · '+current.length+' transaksi</div></div><div class="report-legend"><span><i class="legend-income"></i> Pemasukan</span><span><i class="legend-expense"></i> Pengeluaran</span></div></div>'+(bars?'<div class="report-bars-wrap">'+bars+'</div>':'<div class="empty-state">Belum ada transaksi pada bulan ini.</div>')+'</section><section class="panel report-compare"><div class="panel-head"><div><h2>Perbandingan bulanan</h2><div class="panel-sub">Dibandingkan dengan '+new Date(year,mon-2,1).toLocaleDateString("id-ID",{month:"long",year:"numeric"})+'</div></div></div><div class="compare-row"><span>Pemasukan</span><b>'+money(income)+'</b><small>'+delta(income,prevIncome)+'</small><em>'+money(prevIncome)+'</em></div><div class="compare-row"><span>Pengeluaran</span><b>'+money(expense)+'</b><small>'+delta(expense,prevExpense)+'</small><em>'+money(prevExpense)+'</em></div><div class="compare-row"><span>Selisih bersih</span><b>'+money(net)+'</b><small>'+delta(net,prevNet)+'</small><em>'+money(prevNet)+'</em></div></section>';
      $("#reportMonth").onchange=e=>renderMonthlyReport(e.target.value);
    }catch(err){$("#pageContent").innerHTML='<div class="panel"><h2>Laporan belum dapat dimuat</h2><p class="section-desc">'+esc(err.message)+'</p></div>';}
  }
  async function renderMonthlyBudget(selectedMonth){
    const month=selectedMonth||new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Jakarta"}).slice(0,7);
    const start=month+"-01",parts=month.split("-").map(Number),end=new Date(Date.UTC(parts[0],parts[1],1)).toISOString().slice(0,10);
    $("#pageContent").innerHTML='<div class="kicker">SPEND WITH INTENTION</div><div class="report-heading"><div><h1 class="section-title">Monthly Budget</h1><p class="section-desc">Atur batas pengeluaran per kategori dan pantau pemakaiannya.</p></div><label class="report-period">Pilih bulan<input id="budgetMonth" type="month" value="'+month+'"></label></div><div class="report-loading panel">Memuat anggaran…</div>';
    $("#budgetMonth").onchange=e=>renderMonthlyBudget(e.target.value);
    try{
      const [cats,budgets,tx]=await Promise.all([
        db.from("categories").select("id,name").eq("household_id",householdId).eq("transaction_type","expense").order("name"),
        db.from("monthly_budgets").select("id,category_id,budget_month,amount").eq("household_id",householdId).eq("budget_month",start),
        db.from("transactions").select("category_id,amount").eq("household_id",householdId).eq("transaction_type","expense").gte("transaction_date",start).lt("transaction_date",end)
      ]);
      if(cats.error)throw cats.error;if(budgets.error)throw budgets.error;if(tx.error)throw tx.error;
      const categories=cats.data||[],limits=budgets.data||[],spent=tx.data||[];
      const used=categories.map(c=>({category:c,limit:limits.find(b=>b.category_id===c.id),spent:spent.filter(t=>t.category_id===c.id).reduce((n,t)=>n+Number(t.amount||0),0)}));
      const totalBudget=used.reduce((n,x)=>n+Number(x.limit?.amount||0),0),totalSpent=used.reduce((n,x)=>n+x.spent,0),remaining=totalBudget-totalSpent;
      const cards=used.map(x=>{
        const cap=Number(x.limit?.amount||0),pct=cap?x.spent/cap*100:0,over=cap>0&&x.spent>cap;
        return '<article class="budget-card"><div class="budget-card-head"><div><h2>'+esc(x.category.name)+'</h2><small>'+ (cap?('Anggaran '+money(cap)):'Belum ada anggaran')+'</small></div><button class="text-link budget-edit" data-category="'+x.category.id+'" data-name="'+esc(x.category.name)+'" data-amount="'+(cap||"")+'">'+(cap?"Ubah":"Atur")+'</button></div><div class="budget-amounts"><strong>'+money(x.spent)+'</strong><span>'+(cap?'dari '+money(cap):'sudah digunakan')+'</span></div><div class="budget-progress '+(over?'over':'')+'"><i style="width:'+Math.min(100,pct)+'%"></i></div><div class="budget-foot"><span>'+(cap?pct.toFixed(0)+'% terpakai':'Atur batas untuk memantau')+'</span><b class="'+(over?'over-text':'')+'">'+(cap?(over?'Melebihi '+money(x.spent-cap):'Sisa '+money(cap-x.spent)):'—')+'</b></div></article>';
      }).join("");
      $("#pageContent").innerHTML='<div class="kicker">SPEND WITH INTENTION</div><div class="report-heading"><div><h1 class="section-title">Monthly Budget</h1><p class="section-desc">Atur batas pengeluaran per kategori dan pantau pemakaiannya.</p></div><label class="report-period">Pilih bulan<input id="budgetMonth" type="month" value="'+month+'"></label></div><div class="budget-summary"><div><span>Total anggaran</span><strong>'+money(totalBudget)+'</strong></div><div><span>Total terpakai</span><strong>'+money(totalSpent)+'</strong></div><div><span>'+(remaining>=0?'Sisa anggaran':'Melebihi anggaran')+'</span><strong>'+money(Math.abs(remaining))+'</strong></div></div><form id="budgetForm" class="budget-form" hidden><input type="hidden" name="category_id"><label>Kategori<select name="category_id_display" disabled></select></label><label>Batas anggaran (Rp)<input name="amount" type="number" min="1" step="1" required></label><button class="btn btn-dark btn-small" type="submit">Simpan anggaran</button><button type="button" class="text-link" id="budgetCancel">Batal</button></form><div class="budget-grid">'+(cards||'<section class="panel goal-empty"><b>Belum ada kategori pengeluaran</b><p>Tambahkan kategori bertipe pengeluaran terlebih dahulu.</p></section>')+'</div>';
      $("#budgetMonth").onchange=e=>renderMonthlyBudget(e.target.value);
      document.querySelectorAll(".budget-edit").forEach(btn=>btn.onclick=()=>{
        const form=$("#budgetForm");form.hidden=false;form.elements.category_id.value=btn.dataset.category;form.elements.category_id_display.innerHTML='<option>'+esc(btn.dataset.name)+'</option>';form.elements.amount.value=btn.dataset.amount||"";
        form.scrollIntoView({behavior:"smooth",block:"center"});
      });
      $("#budgetCancel").onclick=()=>{$("#budgetForm").hidden=true;};
      $("#budgetForm").onsubmit=async e=>{
        e.preventDefault();const f=e.currentTarget,category_id=f.elements.category_id.value,amount=Number(f.elements.amount.value);
        if(!Number.isFinite(amount)||amount<=0){toast("Nominal anggaran tidak valid.");return;}
        const {error}=await db.from("monthly_budgets").upsert({household_id:householdId,category_id,budget_month:start,amount,created_by:currentUser.id},{onConflict:"household_id,category_id,budget_month"});
        if(error){toast("Gagal menyimpan anggaran: "+error.message);return;}
        toast("Anggaran berhasil disimpan.");renderMonthlyBudget(month);
      };
    }catch(err){$("#pageContent").innerHTML='<div class="panel"><h2>Anggaran belum dapat dimuat</h2><p class="section-desc">'+esc(err.message)+'</p><p class="section-desc">Pastikan tabel monthly_budgets dan kebijakan aksesnya sudah dibuat di Supabase.</p></div>';}
  }

  async function renderNetWorth(){
    $("#pageContent").innerHTML='<div class="kicker">THE BIGGER PICTURE</div><h1 class="section-title">Net Worth</h1><p class="section-desc">Menghitung aset yang tercatat dikurangi kewajiban yang kalian masukkan.</p><div class="report-loading panel">Menghitung kondisi keuangan…</div>';
    try{
      const gold=await loadGoldAsset();
      const goldValue=Number(gold.grams||0)*Number(gold.buyback_price_per_gram||0);
      const accountTotal=accounts.reduce((sum,a)=>sum+Number(a.current_balance||0),0);
      const assets=accountTotal+goldValue;
      const {data:debts,error}=await db.from("financial_liabilities").select("id,name,amount,visibility,created_by,updated_at").eq("household_id",householdId).order("updated_at",{ascending:false});
      if(error)throw error;
      const liabilities=debts||[];
      const {data:homeLoans,error:homeError}=await db.from("home_installment_accounts").select("id,name,remaining_balance,visibility,created_by").eq("household_id",householdId);
      if(homeError)throw homeError;
      const homeLiabilities=(homeLoans||[]).map(x=>({id:x.id,name:"Cicilan Rumah — "+x.name,amount:x.remaining_balance,visibility:x.visibility,created_by:x.created_by,source:"home"}));
      const allLiabilities=[...liabilities,...homeLiabilities],debtTotal=allLiabilities.reduce((sum,d)=>sum+Number(d.amount||0),0),net=assets-debtTotal;
      const liabilityRows=allLiabilities.length?'<div class="table-wrap"><table class="data-table"><thead><tr><th>KEWAJIBAN</th><th>AKSES</th><th>SISA KEWAJIBAN</th><th></th></tr></thead><tbody>'+allLiabilities.map(d=>'<tr><td><b>'+esc(d.name)+'</b></td><td><span class="pill">'+(d.visibility==="shared"?"Bersama":"Pribadi")+'</span></td><td><b>'+money(d.amount)+'</b></td><td>'+(d.source!=="home"&&d.created_by===currentUser.id?'<button class="text-link danger-link" data-delete-liability="'+d.id+'">Hapus</button>':'')+'</td></tr>').join("")+'</tbody></table></div>':'<div class="empty-state"><div>Belum ada kewajiban yang dicatat.</div></div>';
      $("#pageContent").innerHTML='<div class="kicker">THE BIGGER PICTURE</div><div class="report-heading"><div><h1 class="section-title">Net Worth</h1><p class="section-desc">Estimasi kekayaan bersih berdasarkan aset dan kewajiban yang tercatat.</p></div></div><div class="report-cards"><article class="report-card income-card"><span>Total aset terlihat</span><strong>'+money(assets)+'</strong><small>Rekening yang dapat diakses + emas</small></article><article class="report-card expense-card"><span>Total kewajiban</span><strong>'+money(debtTotal)+'</strong><small>'+allLiabilities.length+' catatan kewajiban</small></article><article class="report-card net-card"><span>Net worth</span><strong>'+money(net)+'</strong><small>Aset dikurangi kewajiban</small></article></div><section class="panel"><div class="panel-head"><div><h2>Rincian aset</h2><div class="panel-sub">Aset pribadi hanya dihitung untuk akun yang bisa diakses oleh pengguna yang sedang login</div></div></div><div class="compare-row"><span>Saldo rekening</span><b>'+money(accountTotal)+'</b></div><div class="compare-row"><span>Emas Tring · '+Number(gold.grams||0).toLocaleString("id-ID",{minimumFractionDigits:4,maximumFractionDigits:4})+' gr</span><b>'+money(goldValue)+'</b></div><p class="panel-sub">Nilai emas memakai harga buyback terakhir yang disimpan. Pastikan harga diperbarui saat berubah.</p></section><section class="panel"><div class="panel-head"><div><h2>Kewajiban / utang</h2><div class="panel-sub">Catat sisa pokok utang, bukan total cicilan masa depan</div></div></div><form id="liabilityForm" class="budget-form"><label>Nama kewajiban<input name="name" maxlength="100" placeholder="Contoh: Sisa KPR" required></label><label>Sisa kewajiban (Rp)<input name="amount" type="number" min="1" step="1" required></label><label>Akses<select name="visibility"><option value="shared">Bersama</option><option value="private">Pribadi</option></select></label><button class="btn btn-dark btn-small" type="submit">＋ Tambah</button></form>'+liabilityRows+'</section>';
      $("#liabilityForm").onsubmit=async e=>{
        e.preventDefault();const fd=new FormData(e.currentTarget),amount=Number(fd.get("amount")),name=String(fd.get("name")).trim(),visibility=String(fd.get("visibility"));
        if(!name||!Number.isFinite(amount)||amount<=0){toast("Nama dan nominal kewajiban harus valid.");return;}
        const {error}=await db.from("financial_liabilities").insert({household_id:householdId,name,amount,visibility,owner_user_id:visibility==="private"?currentUser.id:null,created_by:currentUser.id});
        if(error){toast("Gagal menambahkan kewajiban: "+error.message);return;}
        toast("Kewajiban berhasil dicatat.");renderNetWorth();
      };
      document.querySelectorAll("[data-delete-liability]").forEach(btn=>btn.onclick=async()=>{
        if(!await confirmAction("Hapus kewajiban?","Catatan ini akan dihapus dari perhitungan Net Worth."))return;
        const {error}=await db.from("financial_liabilities").delete().eq("id",btn.dataset.deleteLiability).eq("created_by",currentUser.id);
        if(error){toast("Gagal menghapus: "+error.message);return;}renderNetWorth();toast("Kewajiban dihapus.");
      });
    }catch(err){$("#pageContent").innerHTML='<div class="panel"><h2>Net Worth belum dapat dimuat</h2><p class="section-desc">'+esc(err.message)+'</p></div>';}
  }
  async function renderHome(){
    $("#pageContent").innerHTML='<div class="kicker">A PLACE TO CALL HOME</div><h1 class="section-title">Home installment</h1><p class="section-desc">Catat sisa pokok cicilan rumah. Saldo ini otomatis dihitung sebagai kewajiban di Net Worth.</p><div class="report-loading panel">Memuat data cicilan…</div>';
    try{
      const {data,error}=await db.from("home_installment_accounts").select("id,name,lender,original_amount,remaining_balance,monthly_payment,total_installments,paid_installments,due_day,visibility,created_by,updated_at").eq("household_id",householdId).order("created_at",{ascending:false});
      if(error)throw error;
      const rows=data||[],remaining=rows.reduce((s,x)=>s+Number(x.remaining_balance||0),0);
      const loanIds=rows.map(x=>x.id);
      let paymentHistory=[];
      if(loanIds.length){
        const {data:history,error:historyError}=await db.from("home_installment_payments").select("id,installment_id,amount,installment_amount,payment_date,created_at").in("installment_id",loanIds).order("payment_date",{ascending:false}).order("created_at",{ascending:false});
        if(historyError)throw historyError;
        paymentHistory=history||[];
      }
      const html=rows.length?rows.map(x=>'<article class="budget-card"><div class="budget-card-head"><div><h2>'+esc(x.name)+'</h2><small>'+esc(x.lender||"Pemberi pinjaman tidak dicatat")+' · '+(x.visibility==="shared"?"Bersama":"Pribadi")+'</small></div><span class="pill">Aktif</span></div><div class="budget-amounts"><strong>'+money(x.remaining_balance)+'</strong><span>sisa pokok</span></div><div class="compare-row"><span>Pinjaman awal</span><b>'+money(x.original_amount)+'</b></div><div class="compare-row"><span>Cicilan per bulan</span><b>'+money(x.monthly_payment)+'</b></div><div class="compare-row"><span>Jatuh tempo</span><b>Tanggal '+esc(String(x.due_day||"-"))+'</b></div><div class="installment-progress"><div class="compare-row"><span>Progres cicilan</span><b>'+Number(x.paid_installments||0)+' / '+Number(x.total_installments||180)+' bulan</b></div><div class="budget-progress"><i style="width:'+Math.min(100,Number(x.paid_installments||0)/Math.max(1,Number(x.total_installments||180))*100)+'%"></i></div><small>Sisa '+Math.max(0,Number(x.total_installments||180)-Number(x.paid_installments||0))+' bulan</small></div><form class="installment-payment-form budget-form" data-id="'+x.id+'"><label>Nominal cicilan dibayar (Rp)<input name="installment_amount" type="number" min="1" step="1" value="'+Number(x.monthly_payment||0)+'" required></label><label>Bagian pokok (opsional, Rp)<input name="principal_paid" type="number" min="0" max="'+Number(x.remaining_balance||0)+'" step="1" value="0"></label><label>Tanggal pembayaran<input name="payment_date" type="date" value="'+today+'" required></label><button class="btn btn-dark btn-small" type="submit">Tandai cicilan dibayar</button></form>'+'<section class="installment-history"><div class="panel-head"><div><h3>Riwayat pembayaran</h3><div class="panel-sub">Pembayaran yang dicatat melalui OurFuture</div></div></div>'+((paymentHistory.filter(p=>p.installment_id===x.id).length)?'<div class="table-wrap"><table class="data-table"><thead><tr><th>TANGGAL</th><th>CICILAN DIBAYAR</th><th>BAGIAN POKOK</th></tr></thead><tbody>'+paymentHistory.filter(p=>p.installment_id===x.id).map(p=>'<tr><td>'+new Date(p.payment_date+"T00:00:00").toLocaleDateString("id-ID",{day:"2-digit",month:"short",year:"numeric"})+'</td><td>'+money(p.installment_amount||0)+'</td><td>'+money(p.amount||0)+'</td></tr>').join("")+'</tbody></table></div>':'<p class="panel-sub">Belum ada riwayat digital. Progres '+Number(x.paid_installments||0)+' bulan yang sudah terbayar sebelumnya tetap dihitung.</p>')+'</section>'+(x.created_by===currentUser.id?'<button class="text-link danger-link" data-delete-installment="'+x.id+'">Hapus catatan</button>':'')+'</article>').join(""):'<div class="empty-state"><div><div class="empty-icon">⌂</div>Belum ada catatan cicilan rumah.</div></div>';
      $("#pageContent").innerHTML='<div class="kicker">A PLACE TO CALL HOME</div><div class="report-heading"><div><h1 class="section-title">Home installment</h1><p class="section-desc">Sisa pokok cicilan rumah otomatis mengurangi Net Worth.</p></div></div><div class="report-cards"><article class="report-card expense-card"><span>Total sisa pokok</span><strong>'+money(remaining)+'</strong><small>'+rows.length+' pinjaman tercatat</small></article></div><section class="panel home-installment-add-panel"><div class="panel-head"><div><h2>Tambah cicilan rumah</h2><div class="panel-sub">Form disembunyikan agar halaman lebih ringkas</div></div><button type="button" class="btn btn-dark btn-small" id="toggleHomeInstallmentForm">＋ Tambah</button></div><form id="homeInstallmentForm" class="budget-form" hidden><label>Nama pinjaman<input name="name" maxlength="100" placeholder="Contoh: KPR Rumah" required></label><label>Bank / pemberi pinjaman<input name="lender" maxlength="100" placeholder="Contoh: BTN"></label><label>Pinjaman awal (Rp)<input name="original_amount" type="number" min="1" step="1" required></label><label>Sisa pokok saat ini (Rp)<input name="remaining_balance" type="number" min="0" step="1" required></label><label>Cicilan bulanan (Rp)<input name="monthly_payment" type="number" min="0" step="1" value="0"></label><label>Total tenor (bulan)<input name="total_installments" type="number" min="1" step="1" value="180" required></label><label>Tanggal jatuh tempo<input name="due_day" type="number" min="1" max="31" placeholder="1–31"></label><label>Akses<select name="visibility"><option value="shared">Bersama</option><option value="private">Pribadi</option></select></label><button class="btn btn-dark btn-small" type="submit">＋ Simpan pinjaman</button></form></section><section class="budget-grid home-installment-list">'+html+'</section>';
      $("#toggleHomeInstallmentForm").onclick=()=>{const form=$("#homeInstallmentForm");form.hidden=!form.hidden;$("#toggleHomeInstallmentForm").textContent=form.hidden?"＋ Tambah":"Tutup form";};
      $("#homeInstallmentForm").onsubmit=async e=>{
        e.preventDefault();const fd=new FormData(e.currentTarget),original=Number(fd.get("original_amount")),balance=Number(fd.get("remaining_balance")),payment=Number(fd.get("monthly_payment")||0),day=fd.get("due_day")?Number(fd.get("due_day")):null,name=String(fd.get("name")).trim(),visibility=String(fd.get("visibility"));
        if(!name||!Number.isFinite(original)||original<=0||!Number.isFinite(balance)||balance<0||balance>original||payment<0||(day!==null&&(day<1||day>31))){toast("Periksa kembali data pinjaman dan sisa pokok.");return;}
        const {error}=await db.from("home_installment_accounts").insert({household_id:householdId,name,lender:String(fd.get("lender")||"").trim()||null,original_amount:original,remaining_balance:balance,monthly_payment:payment,due_day:day,total_installments:Number(fd.get("total_installments")||180),paid_installments:0,visibility,owner_user_id:visibility==="private"?currentUser.id:null,created_by:currentUser.id});
        if(error){toast("Gagal menyimpan cicilan: "+error.message);return;}toast("Data cicilan tersimpan.");renderHome();
      };
      document.querySelectorAll(".installment-payment-form").forEach(form=>form.onsubmit=async e=>{
        e.preventDefault();const fd=new FormData(form),installmentAmount=Number(fd.get("installment_amount")),principal=Number(fd.get("principal_paid")||0),item=rows.find(x=>x.id===form.dataset.id);
        if(!item||!Number.isFinite(installmentAmount)||installmentAmount<=0||!Number.isFinite(principal)||principal<0||principal>Number(item.remaining_balance)){toast("Periksa nominal cicilan dan bagian pokok.");return;}
        if(Number(item.paid_installments||0)>=Number(item.total_installments||180)){toast("Seluruh tenor cicilan sudah tercatat lunas.");return;}
        const {error:recordError}=await db.rpc("record_home_installment_payment",{p_installment_id:item.id,p_installment_amount:installmentAmount,p_principal_amount:principal,p_payment_date:fd.get("payment_date")});
        if(recordError){toast("Gagal mencatat pembayaran: "+recordError.message);return;}
        toast("Pembayaran, riwayat, sisa pokok, dan progres tenor berhasil diperbarui.");await renderHome();
      });
      document.querySelectorAll("[data-delete-installment]").forEach(btn=>btn.onclick=async()=>{
        if(!await confirmAction("Hapus pinjaman?","Catatan cicilan dan riwayat pembayarannya akan dihapus."))return;
        const {error}=await db.from("home_installment_accounts").delete().eq("id",btn.dataset.deleteInstallment).eq("created_by",currentUser.id);
        if(error){toast("Gagal menghapus: "+error.message);return;}toast("Catatan cicilan dihapus.");renderHome();
      });
    }catch(err){$("#pageContent").innerHTML='<div class="panel"><h2>Home Installment belum dapat dimuat</h2><p class="section-desc">'+esc(err.message)+'</p></div>';}
  }
  async function loadCategories(){
    const type=$('input[name="txType"]:checked').value;
    const {data,error}=await db.from("categories").select("id,name").eq("household_id",householdId).eq("transaction_type",type).order("name");
    if(error){console.warn(error);return;}
    $("#txCategory").innerHTML='<option value="">Tanpa kategori</option>'+(data||[]).map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join("");
  }
  async function editTransaction(id){
    const t=transactions.find(x=>x.id===id);if(!t||t.created_by!==currentUser.id)return;
    editingTransactionId=id;$("#txAccount").innerHTML=accounts.map(a=>'<option value="'+a.account_id+'">'+esc(a.account_name)+' · '+esc(a.bank_name)+'</option>').join("");
    document.querySelector('input[name="txType"][value="'+t.transaction_type+'"]').checked=true;await loadCategories();
    $("#txAccount").value=t.account_id;$("#txAmount").value=t.amount;$("#txCategory").value=t.category_id||"";
    $("#txDate").value=t.transaction_date;$("#txDescription").value=t.description||"";
    $("#modalTitle").textContent="Edit transaction";$("#saveTransaction").textContent="Simpan perubahan";$("#modalBackdrop").hidden=false;
  }
  async function deleteTransaction(id){
    const t=transactions.find(x=>x.id===id);if(!t||t.created_by!==currentUser.id)return;
    if(!await confirmAction("Hapus transaksi?","Transaksi ini akan dihapus permanen dan saldo rekening akan dihitung ulang."))return;
    const {error}=await db.from("transactions").delete().eq("id",id);
    if(error){toast("Gagal menghapus transaksi: "+error.message);return;}
    await Promise.all([loadAccounts(),loadTransactions()]);navigate(currentView);toast("Transaksi dihapus.");
  }
  async function openTransactionModal(){
    try{
      if(!accounts.length){toast("Tambahkan rekening terlebih dahulu.");navigate("accounts");return;}
      $("#txAccount").innerHTML=accounts.map(a=>'<option value="'+a.account_id+'">'+esc(a.account_name)+' · '+esc(a.bank_name)+'</option>').join("");
      await loadCategories();$("#txDate").value=today;$("#txAmount").value="";$("#txDescription").value="";
      $("#modalBackdrop").hidden=false;
    }catch(e){toast("Tidak dapat membuka form: "+e.message);}
  }
  function closeTransactionModal(){$("#modalBackdrop").hidden=true;editingTransactionId=null;$("#modalTitle").textContent="Add transaction";$("#saveTransaction").textContent="Simpan transaksi";}
  async function saveTransaction(e){
    e.preventDefault();const button=$("#saveTransaction");button.disabled=true;button.textContent="Menyimpan…";
    try{
      const account=accounts.find(a=>a.account_id===$("#txAccount").value);if(!account)throw new Error("Rekening tidak ditemukan di daftar rekening yang dapat diakses. Muat ulang halaman lalu coba lagi.");
      const payload={household_id:householdId,account_id:account.account_id,category_id:$("#txCategory").value||null,transaction_type:$('input[name="txType"]:checked').value,amount:Number($("#txAmount").value),description:$("#txDescription").value.trim()||null,transaction_date:$("#txDate").value,created_by:currentUser.id};
      const result=editingTransactionId?await db.from("transactions").update({household_id:payload.household_id,account_id:payload.account_id,category_id:payload.category_id,transaction_type:payload.transaction_type,amount:payload.amount,description:payload.description,transaction_date:payload.transaction_date}).eq("id",editingTransactionId).eq("created_by",currentUser.id):await db.from("transactions").insert(payload);
      if(result.error)throw result.error;
      closeTransactionModal();await Promise.all([loadAccounts(),loadTransactions()]);navigate(currentView);toast("Transaksi berhasil disimpan.");
    }catch(err){toast("Gagal menyimpan: "+err.message);}
    finally{button.disabled=false;button.textContent="Simpan transaksi";}
  }
  document.addEventListener("DOMContentLoaded",init);
})();