import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Button from 'react-bootstrap/Button';
import Form from 'react-bootstrap/Form';
import Modal from 'react-bootstrap/Modal';
import Nav from 'react-bootstrap/Nav';
import Spinner from 'react-bootstrap/Spinner';
import Tab from 'react-bootstrap/Tab';
import './PatientRegistrationView.css';

/**
 * Presentational-only patient form.
 *
 * This component makes no API calls and stores no patient records. Its controls
 * are disabled by default. The surrounding application must independently
 * implement and verify authentication, tenant/object authorization, CSRF,
 * no-store responses, audit trails and per-patient state isolation before it
 * supplies real patient data or enables protected actions.
 */
const EMPTY = Object.freeze({});
const NONE = Object.freeze([]);

const SEX = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' }
];
const MARITAL = [
  { value: 'Single', label: 'Single' },
  { value: 'Married', label: 'Married' },
  { value: 'Divorced', label: 'Divorced' },
  { value: 'Widowed', label: 'Widowed' }
];
const ORIENTATION = [
  { value: 'Heterosexual', label: 'Heterosexual' },
  { value: 'Homosexual', label: 'Homosexual' },
  { value: 'Bisexual', label: 'Bisexual' },
  { value: 'Other', label: 'Other' }
];
const HOUSING = [
  { value: 'Own', label: 'Own' },
  { value: 'Rent', label: 'Rent' },
  { value: 'Homeless', label: 'Homeless' },
  { value: 'Other', label: 'Other' }
];
const VETERAN = [
  { value: 'None', label: 'None' },
  { value: 'Veteran', label: 'Veteran' },
  { value: 'Active Duty', label: 'Active Duty' },
  { value: 'Family of Veteran', label: 'Family of Veteran' }
];
const YES_NO = [
  { value: 'Yes', label: 'Yes' },
  { value: 'No', label: 'No' }
];

const toOptions = (items, getValue, getLabel) =>
  (Array.isArray(items) ? items : [])
    .map(item => ({ value: getValue(item), label: getLabel(item) }))
    .filter(item => item.value !== null && item.value !== undefined && item.value !== '' && item.label);

// Keep entered values in the input's DOM property rather than a value/checked
// HTML attribute. This is not protection against scripts that can read the UI.
function usePropertyOnlyField(property, value) {
  const ref = useRef(null);
  const committed = useRef(value);

  useLayoutEffect(() => {
    committed.current = value;
    if (ref.current && ref.current[property] !== value) ref.current[property] = value;
  }, [property, value]);

  const restoreIfUnchanged = () => {
    queueMicrotask(() => {
      if (ref.current && ref.current[property] !== committed.current) {
        ref.current[property] = committed.current;
      }
    });
  };
  return [ref, restoreIfUnchanged];
}

function Section({ title, subtitle, children }) {
  const headingId = useId();
  return (
    <section className="patient-form-section" aria-labelledby={headingId}>
      <header className="patient-form-section__header">
        <h3 id={headingId} className="patient-form-section__title">{title}</h3>
        {subtitle ? <p className="patient-form-section__subtitle">{subtitle}</p> : null}
      </header>
      <div className="patient-form-section__body">{children}</div>
    </section>
  );
}

function TextField({
  name, label, value, onChange, disabled, invalid, required = false,
  type = 'text', span = 2, maxLength, inputMode, min, max, readOnly = false
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const describedBy = invalid ? errorId : undefined;
  const isDate = type === 'date';
  const [inputRef, restoreIfUnchanged] = usePropertyOnlyField('value', String(value ?? ''));

  return (
    <div className={`patient-form-field patient-form-field--span-${span}`}>
      <div className={`patient-form-field__control${isDate ? ' patient-form-field__control--date' : ''}`}>
        <Form.Control
          id={id}
          name={name}
          type={type}
          ref={inputRef}
          onChange={event => {
            onChange?.(name, event.target.value);
            restoreIfUnchanged();
          }}
          placeholder=" "
          disabled={disabled}
          readOnly={readOnly}
          aria-required={required || undefined}
          aria-invalid={Boolean(invalid)}
          aria-describedby={describedBy}
          autoComplete="off"
          maxLength={maxLength}
          inputMode={inputMode}
          min={min}
          max={max}
          className="patient-form-input"
        />
        <label className="patient-form-field__label" htmlFor={id}>
          {label}{required ? <span className="patient-form-field__required"> *</span> : null}
        </label>
      </div>
      {invalid ? <div className="patient-form-field__error" id={errorId}>Please review this field.</div> : null}
    </div>
  );
}

function SelectField({
  name, label, value, onChange, disabled, invalid, options = NONE,
  span = 2, required = false, placeholder, floating = false
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const selectedIndex = options.findIndex(option => String(option.value) === String(value ?? ''));
  // Option attributes contain transient positions, not the original identifiers.
  const selectValue = selectedIndex < 0 ? '' : String(selectedIndex + 1);
  return (
    <div className={`patient-form-field patient-form-field--span-${span}`}>
      <div className={`patient-form-select-wrap${floating ? ' patient-form-select-wrap--floating' : ''}`}>
        <Form.Select
          id={id}
          name={name}
          value={selectValue}
          onChange={event => {
            const index = Number(event.target.value) - 1;
            const next = Number.isInteger(index) && index >= 0 ? options[index] : undefined;
            onChange?.(name, next ? next.value : '');
          }}
          disabled={disabled}
          aria-required={required || undefined}
          aria-invalid={Boolean(invalid)}
          aria-describedby={invalid ? errorId : undefined}
          className="patient-form-select"
        >
          <option value="">{placeholder || label}</option>
          {options.map((option, index) => (
            <option key={String(option.value)} value={String(index + 1)}>{option.label}</option>
          ))}
        </Form.Select>
        <label className={floating ? 'patient-form-field__label patient-form-field__label--floating' : 'visually-hidden'} htmlFor={id}>
          {label}{required ? ' (required)' : ''}
        </label>
      </div>
      {invalid ? <div className="patient-form-field__error" id={errorId}>Please review this field.</div> : null}
    </div>
  );
}

function UserOption({ option, selected, disabled, onToggle }) {
  const [inputRef, restoreIfUnchanged] = usePropertyOnlyField('checked', Boolean(selected));
  return (
    <label className="patient-user-options__item">
      <input
        type="checkbox"
        ref={inputRef}
        onChange={() => {
          onToggle(option.value);
          restoreIfUnchanged();
        }}
        disabled={disabled}
      />
      <span>{option.label}</span>
    </label>
  );
}

function AssignUsers({ value, options, onChange, disabled, invalid, required }) {
  const id = useId();
  const wrapperRef = useRef(null);
  const [open, setOpen] = useState(false);
  const selected = Array.isArray(value) ? value.map(String) : [];
  const summary = options.filter(option => selected.includes(String(option.value))).map(option => option.label).join(', ');

  useEffect(() => {
    if (!open) return undefined;
    const closeOnOutside = event => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutside);
    return () => document.removeEventListener('pointerdown', closeOnOutside);
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  const toggle = optionValue => {
    const next = selected.includes(String(optionValue))
      ? selected.filter(item => item !== String(optionValue))
      : [...selected, String(optionValue)];
    const originalValues = next.map(item => options.find(option => String(option.value) === item)?.value ?? item);
    onChange?.('assignedUserIds', originalValues);
  };

  return (
    <div className="patient-form-field patient-form-field--span-3" ref={wrapperRef}>
      <button
        type="button"
        className="patient-user-select"
        aria-label={`Assign To${required ? ', required' : ''}`}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-invalid={Boolean(invalid)}
        aria-describedby={invalid ? `${id}-error` : undefined}
        disabled={disabled}
        onClick={() => setOpen(current => !current)}
        onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}
      >
        <span className={summary ? 'patient-user-select__value' : 'patient-user-select__placeholder'}>
          {summary || `Assign To (Multi-select)${required ? ' *' : ''}`}
        </span>
        <svg className="patient-user-select__chevron" viewBox="0 0 16 16" aria-hidden="true">
          <path d="m3 6 5 5 5-5" />
        </svg>
      </button>
      <div id={`${id}-list`} className="patient-user-options" hidden={!open}>
        {options.length ? options.map(option => (
          <UserOption
            key={String(option.value)}
            option={option}
            selected={selected.includes(String(option.value))}
            onToggle={toggle}
            disabled={disabled}
          />
        )) : <p className="patient-user-options__empty">No users available.</p>}
      </div>
      {invalid ? <div className="patient-form-field__error" id={`${id}-error`}>Please review this field.</div> : null}
    </div>
  );
}

function CheckField({ idPrefix, name, label, checked, onChange, disabled }) {
  const id = `${idPrefix}-${name}`;
  const [inputRef, restoreIfUnchanged] = usePropertyOnlyField('checked', Boolean(checked));
  return (
    <div className="patient-form-field patient-form-field--span-3 patient-form-check">
      <Form.Check
        id={id}
        name={name}
        type="checkbox"
        label={label}
        ref={inputRef}
        onChange={event => {
          onChange?.(name, event.target.checked);
          restoreIfUnchanged();
        }}
        disabled={disabled}
      />
    </div>
  );
}

function Demographics({
  values, errors, change, disabled, users, providers, states,
  allowSensitiveFields, allowLocationCapture, onCaptureLocation, gpsLoading,
  assignUsersRequired
}) {
  const prefix = useId();
  const v = values || EMPTY;
  const e = errors || EMPTY;
  const field = (name, label, extra = EMPTY) => (
    <TextField key={name} name={name} label={label} value={v[name]} onChange={change} disabled={disabled} invalid={Boolean(e[name])} {...extra} />
  );
  const select = (name, label, options, extra = EMPTY) => (
    <SelectField key={name} name={name} label={label} value={v[name]} onChange={change} disabled={disabled} invalid={Boolean(e[name])} options={options} {...extra} />
  );
  const userOptions = toOptions(users, user => user?.id, user => user?.fullName || user?.userName);
  const providerOptions = toOptions(providers, provider => provider?.id, provider => provider?.name || provider?.fullName);

  return (
    <>
      <Section title="Identity" subtitle="Patient name and household info">
        <div className="patient-form-grid">
          {field('patientFirstName', 'First Name', { required: true })}
          {field('middleInitial', 'M.I.', { maxLength: 1 })}
          {field('patientLastName', 'Last Name', { required: true })}
          {field('preferredName', 'Preferred Name', { span: 3 })}
          {field('family', 'Family', { span: 3 })}
        </div>
      </Section>

      <Section title="Contact" subtitle="Phone and email information">
        <div className="patient-form-grid">
          {field('patientPhoneNumber', 'Phone Number', { type: 'tel', inputMode: 'tel', maxLength: 10 })}
          {field('emergencyContactNumber', 'Emergency Contact Number', { type: 'tel', inputMode: 'tel', maxLength: 10 })}
          {field('patientEmail', 'Email', { type: 'email', required: true })}
          <TextField
            name="ssn" label="SSN" value={allowSensitiveFields ? v.ssn : ''}
            onChange={change} disabled={disabled || !allowSensitiveFields}
            invalid={Boolean(e.ssn)} span={2} inputMode="numeric"
          />
        </div>
      </Section>

      <Section title="Current Address" subtitle="Where the patient currently lives">
        <div className="patient-form-grid">
          {field('patientAddressLine1', 'Address Line 1', { span: 3 })}
          {field('patientAddressLine2', 'Address Line 2', { span: 3 })}
          {field('patientCity', 'City')}
          {select('patientState', 'State', states)}
          {field('patientZip', 'ZIP', { inputMode: 'numeric', maxLength: 5 })}
          {field('county', 'County')}
        </div>
        <div className="patient-location">
          <div className="patient-location__heading">
            <div><h4>Fetch Location</h4><p>Coordinates require an approved location workflow.</p></div>
            <Button
              type="button" variant="outline-light" size="sm"
              onClick={() => onCaptureLocation?.()}
              disabled={disabled || gpsLoading || !allowLocationCapture || typeof onCaptureLocation !== 'function'}
            >
              {gpsLoading ? 'Fetching...' : 'Fetch Location'}
            </Button>
          </div>
          <div className="patient-form-grid">
            <TextField name="patientAddressLatitude" label="Latitude" value={allowLocationCapture ? v.patientAddressLatitude : ''} disabled readOnly span={3} />
            <TextField name="patientAddressLongitude" label="Longitude" value={allowLocationCapture ? v.patientAddressLongitude : ''} disabled readOnly span={3} />
          </div>
        </div>
      </Section>

      <Section title="Previous Address & Birth Information" subtitle="Previous address and date of birth">
        <div className="patient-form-grid">
          {field('previousAddress', 'Previous Address', { span: 3 })}
          {field('previousCity', 'Previous City', { span: 3 })}
          {select('previousState', 'Previous State', states)}
          {field('previousZip', 'Previous ZIP', { inputMode: 'numeric', maxLength: 5 })}
          {field('dOB', 'Date of Birth', { type: 'date', required: true })}
        </div>
      </Section>

      <Section title="Demographics" subtitle="Identity and demographic details">
        <div className="patient-form-grid">
          <AssignUsers value={v.assignedUserIds} options={userOptions} onChange={change} disabled={disabled} invalid={Boolean(e.assignedUserIds)} required={assignUsersRequired} />
          {select('providerId', 'Assigned Provider', providerOptions, { span: 3, placeholder: 'Select Provider', floating: true })}
          {select('patienrGender', 'Sex', SEX)}
          {select('maritalStatus', 'Marital Status', MARITAL)}
          <div className="patient-form-grid__spacer" aria-hidden="true" />
          {select('sexualOrientation', 'Sexual Orientation', ORIENTATION, { span: 3 })}
          {field('sexualOrientationOther', 'Other Orientation', { span: 3 })}
          {field('parentGuardian', 'Parent / Guardian', { span: 3 })}
        </div>
      </Section>

      <Section title="Medical Dates" subtitle="Relevant medical timeline">
        <div className="patient-form-grid">
          {field('dateOfIllness', 'Date of Illness', { type: 'date' })}
          {field('dateFirstConsultation', 'Date First Consultation', { type: 'date' })}
          {field('dateOfDeath', 'Date of Death', { type: 'date' })}
        </div>
      </Section>

      <Section title="Status & Race / Ethnicity" subtitle="Housing, school/work, signatures and ethnicity">
        <div className="patient-form-grid">
          {select('residentialStatus', 'Housing / Residential Status', HOUSING, { span: 3 })}
          {field('employerSchoolName', 'Employment / School', { span: 3 })}
          {select('veteranFamilyStatus', 'Veteran / Military Status', VETERAN)}
          {select('studentStatus', 'Student Status', YES_NO)}
          {select('privacyPolicySignedByClient', 'Privacy Notice Signed', YES_NO)}
          {field('reasonClientSigned', 'Reason File Closed', { span: 3 })}
          {field('signedReleaseOnFile', 'Signed Release On File', { span: 3 })}
          <CheckField idPrefix={prefix} name="activeSignature" label="Active Signature" checked={v.activeSignature === 'Yes'} onChange={(name, checked) => change?.(name, checked ? 'Yes' : 'No')} disabled={disabled} />
          <CheckField idPrefix={prefix} name="useAddressFromFamily" label="Use Address From Family" checked={v.useAddressFromFamily} onChange={change} disabled={disabled} />
          <CheckField idPrefix={prefix} name="hispanicLatino" label="Hispanic / Latino" checked={v.hispanicLatino} onChange={change} disabled={disabled} />
          {field('race', 'Specify Race', { span: 3 })}
          <CheckField idPrefix={prefix} name="inActive" label="Inactive" checked={v.inActive} onChange={change} disabled={disabled} />
        </div>
      </Section>
    </>
  );
}

function Insurance({ values, errors, change, disabled, insurances, insuranceTypes }) {
  const prefix = useId();
  const v = values || EMPTY;
  const e = errors || EMPTY;
  const plans = toOptions(insurances, item => item?.planName || item?.name, item => item?.planName || item?.name);
  const field = (name, label, extra = EMPTY) => (
    <TextField key={name} name={name} label={label} value={v[name]} onChange={change} disabled={disabled} invalid={Boolean(e[name])} span={3} {...extra} />
  );
  return (
    <Section title="Patient Insurance" subtitle="Insurance and coverage information">
      <div className="patient-form-grid">
        <SelectField name="planName" label="Plan Name" value={v.planName} onChange={change} disabled={disabled} invalid={Boolean(e.planName)} required options={plans} span={3} />
        <SelectField name="type" label="Type" value={v.type} onChange={change} disabled={disabled} invalid={Boolean(e.type)} required options={insuranceTypes} span={3} />
        {field('groupNumber', 'Group Number')}
        {field('policyNumber', 'Policy Number', { required: true })}
        {field('memberId', 'Member ID')}
        {field('relation', 'Relation')}
        {field('copay', 'Copay', { type: 'number', min: '0' })}
        {field('deductible', 'Deductible', { type: 'number', min: '0' })}
        {field('startDate', 'Start Date', { type: 'date' })}
        {field('endDate', 'End Date', { type: 'date' })}
        <CheckField idPrefix={prefix} name="inactive" label="Mark Insurance as Inactive" checked={v.inactive} onChange={change} disabled={disabled} />
      </div>
    </Section>
  );
}

/**
 * UI-only controlled view. Pass onDemographicsChange/onInsuranceChange as
 * (fieldName, nextValue) callbacks. Save callbacks receive no patient data;
 * the parent is responsible for validation and secure submission. `editable`
 * and `canSubmit` default to false and do not replace server authorization.
 */
export default function PatientRegistrationView({
  show = false,
  onHide,
  isEdit = false,
  activeTab = 'demographics',
  onSelectTab,
  demographics = EMPTY,
  insurance = EMPTY,
  errors = EMPTY,
  users = NONE,
  providers = NONE,
  states = NONE,
  insurances = NONE,
  insuranceTypes = NONE,
  onDemographicsChange,
  onInsuranceChange,
  onSaveDemographics,
  onSaveInsurance,
  onCaptureLocation,
  loading = false,
  saving = false,
  gpsLoading = false,
  editable = false,
  canSubmit = false,
  allowSensitiveFields = false,
  allowLocationCapture = false,
  assignUsersRequired = false
}) {
  const titleId = useId();
  const demoFormId = `${titleId}-demographics-form`;
  const insuranceFormId = `${titleId}-insurance-form`;
  const insuranceTab = activeTab === 'insurance' && isEdit;
  const disabled = !editable || loading || saving;
  const currentSubmit = insuranceTab ? onSaveInsurance : onSaveDemographics;
  const close = () => { if (!saving) onHide?.(); };
  const selectTab = next => {
    if (!saving && (next !== 'insurance' || isEdit)) onSelectTab?.(next);
  };
  const submit = (event, callback) => {
    event.preventDefault();
    if (!disabled && canSubmit && typeof callback === 'function') callback();
  };

  return (
    <Modal
      show={Boolean(show)}
      onHide={close}
      size="xl"
      centered
      scrollable
      backdrop="static"
      keyboard={!saving}
      dialogClassName="patient-registration-dialog"
      aria-labelledby={titleId}
    >
      <div className="patient-registration__header">
        <h2 id={titleId}>{isEdit ? 'Edit Patient' : 'Add New Patient'}</h2>
        <button type="button" className="patient-registration__close" aria-label="Close" onClick={close} disabled={saving}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" /></svg>
        </button>
      </div>

      <Tab.Container activeKey={insuranceTab ? 'insurance' : 'demographics'} onSelect={selectTab}>
        <Nav variant="tabs" className="patient-registration__tabs" aria-label="Patient registration sections">
          <Nav.Item>
            <Nav.Link eventKey="demographics" disabled={saving}>
              <svg className="patient-registration__tab-icon" viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="8" cy="6" r="3" /><path d="M2.5 17v-1.3a5.5 5.5 0 0 1 9-4.2M15 12v5M12.5 14.5h5" />
              </svg>
              Demographics
            </Nav.Link>
          </Nav.Item>
          <Nav.Item><Nav.Link eventKey="insurance" disabled={!isEdit || saving}>Insurance</Nav.Link></Nav.Item>
        </Nav>

        <Modal.Body className="patient-registration__body">
          {loading ? (
            <div className="patient-registration__loading" role="status">
              <Spinner animation="border" size="sm" /><span>Loading patient data…</span>
            </div>
          ) : (
            <Tab.Content>
              <Tab.Pane eventKey="demographics" mountOnEnter unmountOnExit>
                <Form id={demoFormId} noValidate autoComplete="off" onSubmit={event => submit(event, onSaveDemographics)}>
                  <Demographics
                    values={demographics} errors={errors} change={onDemographicsChange} disabled={disabled}
                    users={users} providers={providers} states={states} allowSensitiveFields={allowSensitiveFields}
                    allowLocationCapture={allowLocationCapture} onCaptureLocation={onCaptureLocation}
                    gpsLoading={gpsLoading} assignUsersRequired={assignUsersRequired}
                  />
                </Form>
              </Tab.Pane>
              <Tab.Pane eventKey="insurance" mountOnEnter unmountOnExit>
                <Form id={insuranceFormId} noValidate autoComplete="off" onSubmit={event => submit(event, onSaveInsurance)}>
                  <Insurance values={insurance} errors={errors} change={onInsuranceChange} disabled={disabled} insurances={insurances} insuranceTypes={insuranceTypes} />
                </Form>
              </Tab.Pane>
            </Tab.Content>
          )}
        </Modal.Body>

        <div className="patient-registration__footer">
          <Button type="button" variant="light" onClick={close} disabled={saving}>Cancel</Button>
          <Button
            type="submit"
            variant="primary"
            form={insuranceTab ? insuranceFormId : demoFormId}
            disabled={disabled || !canSubmit || typeof currentSubmit !== 'function'}
          >
            {saving ? <><Spinner animation="border" size="sm" aria-hidden="true" /> Saving…</> : 'Save'}
          </Button>
        </div>
      </Tab.Container>
    </Modal>
  );
}
