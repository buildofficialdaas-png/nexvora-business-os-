import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from './firebase-applet-config.json';
import fs from 'node:fs';

// This script verifies connection to the actual Firestore DB using Admin SDK credentials
async function verifyPersistence() {
  console.log('--- Starting Real Firestore Persistence Verification ---');
  
  if (getApps().length === 0) {
    initializeApp({
        projectId: firebaseConfig.projectId,
    });
  }
  
  const db = getFirestore(firebaseConfig.firestoreDatabaseId);
  const testRef = db.collection('test_persistence').doc('verification_record');
  
  const testData = {
    timestamp: new Date().toISOString(),
    message: 'MVP Gate: Real Persistence Verification',
    verified: true
  };

  try {
    console.log('Writing test record...');
    await testRef.set(testData);
    
    console.log('Reading test record back...');
    const snap = await testRef.get();
    
    if (snap.exists && snap.data()?.message === testData.message) {
      console.log('[PASS] Real Firestore read/write persistence verified.');
      
      console.log('Updating test record...');
      await testRef.update({ verified: false });
      const snapUpdated = await testRef.get();
      if (snapUpdated.data()?.verified === false) {
          console.log('[PASS] Real Firestore update persistence verified.');
      }
      
      console.log('Cleaning up...');
      await testRef.delete();
      console.log('[PASS] Cleanup successful.');
    } else {
      console.error('[FAIL] Read data did not match written data.');
    }
  } catch (err) {
    console.error('[FAIL] Firestore operation failed:', err);
    process.exit(1);
  }
}

verifyPersistence();
