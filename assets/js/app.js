(() => {
  "use strict";
  const $ = (selector, root=document) => root.querySelector(selector);
  const money = value => new Intl.NumberFormat("id-ID",{style:"currency",currency:"IDR",maximumFractionDigits:0}).format(Number(value)||0);
  const today = new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Jakarta"});
  let db = null, currentUser = null, householdId = null, accounts = [], transactions = [], memberNames = {}, currentView = "overview";

  const authScreen=$("#authScreen"), appShell=$("#appShell"), authMessage=$("#authMessage");
  const say = (message, error=false) => { authMessage.textContent=message; authMessage.style.color=error?"#ffb7a6":"#9bb2a3"; };
  const toast = message => { const el=$("#toast"); el.textContent=message; el.classList.add("show"); clearTimeout(toast.timer); toast.timer=setTimeout(()=>el.classList.remove("show"),2800); };
  const esc = value => String(value??"").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

  function configReady(){
    const c=window.OURFUTURE_CONFIG;
    return c && c.SUPABASE_URL.startsWith("https://") && !c.SUPABASE_URL.includes("YOUR_") && c.SUPABASE_ANON_KEY && !c.SUPABASE_ANON_KEY.includes("YOUR_");
  }
  function init(){
    $("#todayLabel").textContent=new Intl.DateTimeFormat("id-ID",{weekday:"short",day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Jakarta"}).format(new Date());
    $("#txDate").value=today;
    $("#loginForm").addEventListener("submit",login);
    $("#logoutButton").addEventListener("click",logout);
    $("#quickAdd").addEventListener("click",openTransactionModal);
    $("#modalClose").addEventListener("click",closeTransactionModal);
    $("#modalBackdrop").addEventListener("click",e=>{if(e.target.id==="modalBackdrop")closeTransactionModal();});
    $("#transactionForm").addEventListener("submit",saveTransaction);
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
  function showAuth(){currentUser=null;householdId=null;appShell.hidden=true;authScreen.hidden=false;}
  async function boot(user){
    currentUser=user;authScreen.hidden=true;appShell.hidden=false;
    $("#profileEmail").textContent=user.email||"Signed in";$("#profileName").textContent=user.user_metadata?.full_name||"OurFuture member";$("#avatar").textContent=(user.email||"O").slice(0,1).toUpperCase();
    try{
      const {data,error}=await db.from("household_members").select("household_id,role").eq("user_id",user.id).limit(1).maybeSingle();
      if(error)throw error;if(!data){renderSetupNeeded();return;}
      householdId=data.household_id;
      await Promise.all([loadAccounts(),loadTransactions(),loadMemberNames()]);
      navigate("overview");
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
  async function loadMemberNames(){
    const {data,error}=await db.from("household_members").select("user_id,display_name").eq("household_id",householdId);
    if(error)throw error;
    memberNames=Object.fromEntries((data||[]).map(m=>[m.user_id,m.display_name||"Anggota"]));
  }
  function navigate(view){
    currentView=view;$("#sidebar").classList.remove("open");
    document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
    const titles={overview:"Overview",accounts:"Accounts",transactions:"Transactions",goals:"Wedding fund",home:"Home installment"};
    $("#pageLabel").textContent=titles[view]||"Overview";
    if(view==="overview")renderOverview();else if(view==="accounts")renderAccounts();else if(view==="transactions")renderTransactions();else if(view==="goals")renderGoals();else if(view==="home")renderHome();
  }
  function renderOverview(){
    const total = accounts.reduce((s,a)=>s+Number(a.current_balance||0),0);
    const income=transactions.filter(t=>t.transaction_type==="income").reduce((s,t)=>s+Number(t.amount),0);
    const expense=transactions.filter(t=>t.transaction_type==="expense").reduce((s,t)=>s+Number(t.amount),0);
    const accountHtml=accounts.length?accounts.slice(0,5).map(a=>'<div class="account-row"><div class="bank-icon">'+esc((a.bank_name||"OF").slice(0,2).toUpperCase())+'</div><div class="account-info"><b>'+esc(a.account_name)+'</b><small>'+esc(a.bank_name)+' · '+(a.visibility==="shared"?"Bersama":"Pribadi")+'</small></div><div class="account-balance">'+money(a.current_balance)+'</div></div>').join(""):'<div class="empty-state"><div><div class="empty-icon">▤</div>Belum ada rekening.<br>Tambahkan rekening pertama untuk memulai.</div></div>';
    $("#pageContent").innerHTML='<div class="welcome"><div><div class="kicker">YOUR FINANCIAL SPACE</div><h1>Good things are built <span style="color:#78965a">together.</span></h1><p>Selangkah demi selangkah, menuju rencana yang kalian impikan.</p></div><button class="btn btn-dark" id="overviewAdd">＋ Add transaction</button></div><div class="metric-grid"><article class="metric highlight"><span class="metric-label">Saldo yang dapat kamu akses</span><strong>'+money(total)+'</strong><small>Gabungan akun yang terlihat olehmu</small></article><article class="metric"><span class="metric-label">Total pemasukan tercatat</span><strong>'+money(income)+'</strong><small>30 transaksi terakhir</small></article><article class="metric"><span class="metric-label">Total pengeluaran tercatat</span><strong>'+money(expense)+'</strong><small>30 transaksi terakhir</small></article><article class="metric"><span class="metric-label">Rekening aktif</span><strong>'+accounts.length+'</strong><small>Privat dan bersama</small></article></div><div class="content-grid"><section class="panel"><div class="panel-head"><div><h2>Accounts</h2><div class="panel-sub">Rekening yang dapat kamu akses</div></div><button class="text-link" id="allAccounts">Lihat semua ↗</button></div><div class="account-list">'+accountHtml+'</div></section><section class="panel"><div class="panel-head"><div><h2>Recent transactions</h2><div class="panel-sub">Aktivitas keuangan terbaru</div></div><button class="text-link" id="allTransactions">Semua ↗</button></div>'+transactionRows(transactions.slice(0,5))+'</section></div>';
    $("#overviewAdd").onclick=openTransactionModal;$("#allAccounts").onclick=()=>navigate("accounts");$("#allTransactions").onclick=()=>navigate("transactions");
  }
  function transactionRows(rows){
    if(!rows.length)return '<div class="empty-state"><div><div class="empty-icon">↕</div>Belum ada transaksi.<br>Catat pemasukan atau pengeluaran pertamamu.</div></div>';
    return '<div class="transaction-list">'+rows.map(t=>'<div class="transaction-row"><div class="transaction-symbol '+(t.transaction_type==="expense"?"expense":"")+'">'+(t.transaction_type==="income"?"↙":"↗")+'</div><div class="transaction-details"><b>'+esc(t.description|| (t.transaction_type==="income"?"Pemasukan":"Pengeluaran"))+'</b><small>'+esc(t.accounts?.account_name||"Rekening")+' · '+esc(t.transaction_date)+' · Dibuat oleh '+esc(memberNames[t.created_by]||"Anggota")+'</small></div><div class="transaction-amount '+(t.transaction_type==="income"?"positive":"negative")+'">'+(t.transaction_type==="income"?"+":"−")+money(t.amount)+'</div></div>').join("")+'</div>';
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
    $("#pageContent").innerHTML='<div class="kicker">EVERY MOVE MATTERS</div><h1 class="section-title">Transactions</h1><p class="section-desc">Catatan pemasukan dan pengeluaran dari rekening yang dapat kamu akses.</p><section class="panel"><div class="panel-head"><div><h2>Riwayat transaksi</h2><div class="panel-sub">30 transaksi terbaru</div></div><button class="btn btn-dark btn-small" id="txAdd">＋ Tambah</button></div>'+transactionRows(transactions)+'</section>';
    $("#txAdd").onclick=openTransactionModal;
  }
  function renderGoals(){ $("#pageContent").innerHTML='<div class="kicker">THE DREAM WE ARE BUILDING</div><h1 class="section-title">Wedding fund</h1><p class="section-desc">Ruang untuk target dan kontribusi dana pernikahan kalian.</p><section class="panel"><div class="empty-state"><div><div class="empty-icon">✳</div>Target pernikahan belum dibuat.<br>Fitur pengaturan target akan segera diaktifkan.</div></div></section>'; }
  function renderHome(){ $("#pageContent").innerHTML='<div class="kicker">A PLACE TO CALL HOME</div><h1 class="section-title">Home installment</h1><p class="section-desc">Pantau riwayat pembayaran cicilan rumah.</p><section class="panel"><div class="empty-state"><div><div class="empty-icon">⌂</div>Belum ada catatan cicilan rumah.</div></div></section>'; }
  async function loadCategories(){
    const type=$('input[name="txType"]:checked').value;
    const {data,error}=await db.from("categories").select("id,name").eq("household_id",householdId).eq("transaction_type",type).order("name");
    if(error){console.warn(error);return;}
    $("#txCategory").innerHTML='<option value="">Tanpa kategori</option>'+(data||[]).map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join("");
  }
  async function openTransactionModal(){
    try{
      if(!accounts.length){toast("Tambahkan rekening terlebih dahulu.");navigate("accounts");return;}
      $("#txAccount").innerHTML=accounts.map(a=>'<option value="'+a.account_id+'">'+esc(a.account_name)+' · '+esc(a.bank_name)+'</option>').join("");
      await loadCategories();$("#txDate").value=today;$("#txAmount").value="";$("#txDescription").value="";
      $("#modalBackdrop").hidden=false;
    }catch(e){toast("Tidak dapat membuka form: "+e.message);}
  }
  function closeTransactionModal(){$("#modalBackdrop").hidden=true;}
  async function saveTransaction(e){
    e.preventDefault();const button=$("#saveTransaction");button.disabled=true;button.textContent="Menyimpan…";
    try{
      const account=accounts.find(a=>a.account_id===$("#txAccount").value);if(!account)throw new Error("Rekening tidak ditemukan di daftar rekening yang dapat diakses. Muat ulang halaman lalu coba lagi.");
      const payload={household_id:householdId,account_id:account.account_id,category_id:$("#txCategory").value||null,transaction_type:$('input[name="txType"]:checked').value,amount:Number($("#txAmount").value),description:$("#txDescription").value.trim()||null,transaction_date:$("#txDate").value,created_by:currentUser.id};
      const {error}=await db.from("transactions").insert(payload);if(error)throw error;
      closeTransactionModal();await Promise.all([loadAccounts(),loadTransactions()]);navigate(currentView);toast("Transaksi berhasil disimpan.");
    }catch(err){toast("Gagal menyimpan: "+err.message);}
    finally{button.disabled=false;button.textContent="Simpan transaksi";}
  }
  document.addEventListener("DOMContentLoaded",init);
})();