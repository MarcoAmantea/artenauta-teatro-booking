'use strict';
const {initializeApp,deleteApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getFirestore,Timestamp}=require('firebase-admin/firestore');

async function main(){
  for(const [key,port] of [['FIRESTORE_EMULATOR_HOST',8087],['FIREBASE_AUTH_EMULATOR_HOST',9099]]) {
    if(process.env[key]!=='127.0.0.1:'+port) throw new Error('Configura '+key+' per l’emulatore locale.');
  }
  const password=process.env.ARTENAUTA_DEMO_PASSWORD;
  if(!password || password.length<8) throw new Error('Imposta ARTENAUTA_DEMO_PASSWORD con almeno 8 caratteri.');
  const app=initializeApp({projectId:'demo-artenauta-booking'});
  try {
    const auth=getAuth(),db=getFirestore();
    const email='admin@artenauta.example';
    let user;
    try{user=await auth.getUserByEmail(email);}
    catch(error){if(error.code!=='auth/user-not-found')throw error;}
    user=user?await auth.updateUser(user.uid,{password}):await auth.createUser({email,password});
    await auth.setCustomUserClaims(user.uid,{admin:true});
    const batch=db.batch();
    for(const [id,title,days,special] of [['prova-1','Storie di scena',5,false],['prova-2','Storie di scena',6,false],['prova-3','La stanza delle voci',13,true]]) {
      batch.set(db.collection('spettacoli').doc(id),{titolo:title,data:Timestamp.fromMillis(Date.now()+days*86400000),prezzoBase:1200,attivo:true,seatMapKey:"diana-official",eventoSpeciale:special},{merge:true});
    }
    await batch.commit();
    console.log('Demo locale pronta. Accedi con '+email+' e la password che hai impostato.');
  }finally{await deleteApp(app);}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
