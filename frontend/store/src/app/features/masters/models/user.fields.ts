import { FieldConfig } from "./field-config.model";

export const USER_FIELDS: FieldConfig[] = [
  {
    name: 'username',
    label: 'Username',
    type: 'text',
    required: true,
    width: '200px',
    disabled: (edit) => edit,
    errors: {
      required: 'Username required'
    }
  },
  {
    name: 'password',
    label: 'Password',
    type: 'password',
    required: true,
    width: '200px',
    placeholder: 'Enter password',
    errors: {
      required: 'Password required'
    }
  },
  {
    name: 'email',
    label: 'Email',
    type: 'email',
    required: true,
    pattern: /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/,
    width: '220px',
    placeholder: 'user@example.com',
    errors: {
      required: 'Email required',
      email: 'Enter a valid email address (e.g. user@example.com)',
      pattern: 'Enter a valid email address (e.g. user@example.com)'
    }
  },
  {
    name: 'mobile_number',
    label: 'Mobile',
    type: 'text',
    required: true,
    pattern: /^[0-9]{10}$/,
    numbersOnly: true,
    width: '140px',
    placeholder: '10-digit mobile number',
    errors: {
      required: 'Mobile required',
      pattern: 'Enter valid 10-digit mobile number'
    }
  },
  {
    name: 'role_id',
    label: 'Role',
    type: 'select',
    required: true,
    width: '180px',
    options: [] 
  }
];