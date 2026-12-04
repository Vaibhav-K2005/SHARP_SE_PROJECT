// server/data/db.js
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { MongoClient } from 'mongodb';
import { getInitialData } from './seedData.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_PATH = path.join(__dirname, 'db.json');

class Database {
  constructor() {
    this.data = null;
    this.mongoClient = null;
    this.mongoCollection = null;
    this.mongoStateId = process.env.MONGODB_STATE_ID || 'sharp-demo-state';
    this.ready = this.init();
  }

  async init() {
    const fileData = this.loadFromFile();
    this.data = fileData || getInitialData();
    this.ensureLaundryStaffDemoAccount();
    this.ensureDevelopmentDemoPasswords();

    const mongoUri = process.env.MONGODB_URI;
    if (mongoUri) {
      try {
        this.mongoClient = new MongoClient(mongoUri);
        await this.mongoClient.connect();
        const dbName = process.env.MONGODB_DB || 'sharp_hostel_portal';
        const collectionName = process.env.MONGODB_COLLECTION || 'app_state';
        this.mongoCollection = this.mongoClient.db(dbName).collection(collectionName);

        const storedState = await this.mongoCollection.findOne({ _id: this.mongoStateId });
        if (storedState?.data) {
          this.data = storedState.data;
          this.saveToFile();
          console.log(`MongoDB persistence enabled: loaded state "${this.mongoStateId}" from ${dbName}.${collectionName}`);
        } else {
          await this.saveToMongo();
          console.log(`MongoDB persistence enabled: seeded state "${this.mongoStateId}" in ${dbName}.${collectionName}`);
        }
      } catch (err) {
        console.error('MongoDB connection failed. Falling back to db.json persistence:', err.message);
        this.mongoClient = null;
        this.mongoCollection = null;
      }
    }

    await this.ensureConfiguredAdminPassword();

    if (!fileData && !this.mongoCollection) {
      this.saveToFile();
    }
  }

  async ensureConfiguredAdminPassword() {
    const configuredPassword = process.env.ADMIN_PASSWORD;
    if (!configuredPassword) return;
    if (configuredPassword.length < 12) {
      throw new Error('ADMIN_PASSWORD must contain at least 12 characters');
    }

    const admin = this.data?.users?.find(user => user.id === 'admin-1' && user.role === 'admin');
    if (!admin) throw new Error('Seed admin account was not found');

    const alreadyConfigured = admin.passwordHash && await bcrypt.compare(configuredPassword, admin.passwordHash);
    if (alreadyConfigured) return;

    admin.passwordHash = await bcrypt.hash(configuredPassword, 12);
    this.saveToFile();
    await this.saveToMongo();
    console.log('Configured production password for the admin account.');
  }

  ensureDevelopmentDemoPasswords() {
    if (process.env.NODE_ENV === 'production') return;
    const demoIds = new Set(['admin-1', 'caretaker-m', 'mess-manager-o', 'laundry-staff-o']);
    this.data?.users?.forEach(user => {
      if (demoIds.has(user.id) && !user.passwordHash) user.passwordHash = '$2b$12$F4chtdjuUPqWONsx5lUxpux6f3dNeNAzmt2PoLFjB9Y6z.CDJfEZ2';
    });
  }

  ensureLaundryStaffDemoAccount() {
    const users = this.data?.users || [];
    if (users.some(user => user.role === 'laundry_staff')) return;
    users.push({
      id: 'laundry-staff-o',
      role: 'laundry_staff',
      fullName: 'Laundry Desk Demo',
      email: 'laundry@thapar.edu',
      verified: true,
      hostelName: 'Hostel O'
    });
  }

  loadFromFile() {
    if (!fs.existsSync(DB_PATH)) return null;
    try {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      return JSON.parse(raw);
    } catch (err) {
      console.error('Error reading db.json, falling back to seed data:', err);
      return null;
    }
  }

  saveToFile() {
    try {
      const tempPath = `${DB_PATH}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 2), 'utf-8');
      fs.renameSync(tempPath, DB_PATH);
    } catch (err) {
      try {
        fs.writeFileSync(DB_PATH, JSON.stringify(this.data, null, 2), 'utf-8');
      } catch (fallbackErr) {
        console.error('Failed to write DB:', fallbackErr);
      }
    }
  }

  async saveToMongo() {
    if (!this.mongoCollection) return;
    try {
      await this.mongoCollection.replaceOne(
        { _id: this.mongoStateId },
        { _id: this.mongoStateId, data: this.data, updatedAt: new Date() },
        { upsert: true }
      );
    } catch (err) {
      console.error('Failed to persist state to MongoDB:', err.message);
    }
  }

  save() {
    this.saveToFile();
    if (this.mongoCollection) {
      this.saveToMongo();
    }
  }

  reset() {
    this.data = getInitialData();
    this.save();
    return this.data;
  }

  resetToCleanAdminState() {
    const existingAdmin = this.data?.users?.find(user => user.id === 'admin-1' && user.role === 'admin');
    const cleanData = getInitialData();
    cleanData.users = existingAdmin ? [existingAdmin] : cleanData.users.filter(user => user.role === 'admin');
    this.data = cleanData;
    this.save();
    return this.data;
  }

  deleteUserAndOwnedData(userId) {
    const user = this.data?.users?.find(item => item.id === userId);
    if (!user || user.role === 'admin' || user.id === 'admin-1') return null;

    this.data.users = this.data.users.filter(item => item.id !== userId);
    this.data.notifications = (this.data.notifications || []).filter(item => item.recipientId !== userId);
    this.data.complaints = (this.data.complaints || []).filter(item => item.studentId !== userId && item.parentId !== userId);
    this.data.messFeedback = (this.data.messFeedback || []).filter(item => item.studentId !== userId && item.reporterId !== userId);
    this.data.leaveRequests = (this.data.leaveRequests || []).filter(item => item.studentId !== userId);
    this.data.localEntryRequests = (this.data.localEntryRequests || []).filter(item => item.studentId !== userId);
    this.data.passes = (this.data.passes || []).filter(item => item.studentId !== userId);
    this.data.studentPreferences = (this.data.studentPreferences || []).filter(item => item.studentId !== userId);
    this.data.roommateInvitations = (this.data.roommateInvitations || []).filter(item => item.fromStudentId !== userId && item.toStudentId !== userId);
    this.data.clusters = (this.data.clusters || [])
      .map(cluster => ({
        ...cluster,
        memberIds: (cluster.memberIds || []).filter(id => id !== userId),
        pendingMembers: (cluster.pendingMembers || []).filter(member => member.studentId !== userId)
      }))
      .filter(cluster => cluster.leaderId !== userId && (cluster.memberIds?.length || cluster.pendingMembers?.length));
    this.save();
    return user;
  }

  // Generic collection helpers
  getCollection(name) {
    if (!this.data[name]) {
      this.data[name] = [];
    }
    return this.data[name];
  }

  findById(collectionName, id) {
    const coll = this.getCollection(collectionName);
    return coll.find(item => item.id === id) || null;
  }

  find(collectionName, predicate) {
    const coll = this.getCollection(collectionName);
    return coll.filter(predicate);
  }

  findOne(collectionName, predicate) {
    const coll = this.getCollection(collectionName);
    return coll.find(predicate) || null;
  }

  insert(collectionName, item) {
    const coll = this.getCollection(collectionName);
    if (!item.id) {
      item.id = `${collectionName.slice(0, 3)}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    }
    coll.push(item);
    this.save();
    return item;
  }

  update(collectionName, id, updates) {
    const coll = this.getCollection(collectionName);
    const index = coll.findIndex(item => item.id === id);
    if (index === -1) return null;
    coll[index] = { ...coll[index], ...updates };
    this.save();
    return coll[index];
  }

  delete(collectionName, id) {
    const coll = this.getCollection(collectionName);
    const index = coll.findIndex(item => item.id === id);
    if (index === -1) return false;
    coll.splice(index, 1);
    this.save();
    return true;
  }

  // Specific singletons
  getConfig() {
    return this.data.allocationConfig;
  }

  updateConfig(updates) {
    this.data.allocationConfig = { ...this.data.allocationConfig, ...updates };
    this.save();
    return this.data.allocationConfig;
  }

  getActiveSemester() {
    const semesters = this.getCollection('semesters');
    return semesters.find(s => s.status === 'ACTIVE') || semesters[0];
  }

  updateActiveSemesterPhase(phaseNumber) {
    const activeSem = this.getActiveSemester();
    if (activeSem) {
      activeSem.activePhase = phaseNumber;
      this.save();
    }
    return activeSem;
  }

  startAllotmentPhase(phase = 1) {
    const activeSem = this.getActiveSemester();
    if (activeSem) {
      activeSem.allotmentStatus = 'ACTIVE';
      activeSem.activePhase = phase;
      activeSem.preferenceWindowClosed = false;
      activeSem.preferenceWindowClosedAt = null;
      activeSem.allocationStartDate = new Date().toISOString();
      this.save();
    }
    return activeSem;
  }

  endAllotmentPhase() {
    const activeSem = this.getActiveSemester();
    if (activeSem) {
      activeSem.allotmentStatus = 'ENDED';
      activeSem.allocationEndDate = new Date().toISOString();
      this.save();
    }
    return activeSem;
  }

  resetAllotmentPhase() {
    const activeSem = this.getActiveSemester();
    if (activeSem) {
      activeSem.allotmentStatus = 'NOT_STARTED';
      activeSem.activePhase = 1;
      activeSem.preferenceWindowClosed = false;
      activeSem.preferenceWindowClosedAt = null;
      activeSem.allocationStartDate = null;
      activeSem.allocationEndDate = null;
      this.save();
    }
    return activeSem;
  }
}

export const db = new Database();
