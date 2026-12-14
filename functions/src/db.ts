import { getFirestore, type Firestore } from 'firebase-admin/firestore';

/**
 * Firestore 인스턴스. 이 프로젝트는 이름 있는 DB(kg-kyg-tomatok)를 쓰므로
 * FIRESTORE_DATABASE_ID가 있으면 그 DB를, 없으면 (default) DB를 연다.
 */
export function getDb(): Firestore {
  const id = process.env.FIRESTORE_DATABASE_ID?.trim();
  return id ? getFirestore(id) : getFirestore();
}
