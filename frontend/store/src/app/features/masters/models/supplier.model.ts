export interface Supplier {
  id?: number;                
  supplier_code: string;
  supplier_name: string;
  contact_person?: string;
  mobile_number: string;
  address?: string;
  office_number?: string;
  email?: string;
  website?: string;
  gst_number?: string;
  is_locked?: number | boolean;
}
