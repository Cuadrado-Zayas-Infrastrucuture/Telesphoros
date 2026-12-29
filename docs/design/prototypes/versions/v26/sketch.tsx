import "./chat";
import "./outcomes";

import "./intake";

import {mountPatient} from './checkin'
window.mountPatient=mountPatient
import {questions} from './patient-model.mjs'
window.patientLabel26=k=>questions[k].label[0]
