declare module 'zklib-js' {
  class ZKLib {
    constructor(ip: string, port: number, timeout: number, inport: number);
    createSocket(): Promise<boolean>;
    getInfo(): Promise<any>;
    getAttendances(): Promise<{ data: any[] }>;
    setUser(uid: number, userid: string, password: string, name: string, role: number, cardno: string): Promise<boolean>;
    deleteUser(uid: number): Promise<boolean>;
    clearAttendanceLog(): Promise<boolean>;
    disconnect(): Promise<void>;
  }
  export default ZKLib;
}
