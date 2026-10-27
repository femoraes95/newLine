select 'PAC- ' || p.nm_paciente as name,
       a.cd_atendimento as cardnumber,
       a.cd_paciente as doc
  from atendime a,
       paciente p
 where a.cd_paciente = p.cd_paciente
   and a.hr_atendimento >= sysdate - numtodsinterval(
   60,
   'SECOND'
)


--  {
--   "name": "PAC - <nome>",
--   "cardNumber": "<cd_atendimento>",
--   "type": "person",
--   "doc": "<cd_paciente>"
-- }